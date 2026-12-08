import { createClient, type Session, type SupabaseClient, type User } from "@supabase/supabase-js";
import { AuthError, type AuthService, type AuthUser, type LoginResult } from "./controllers/authController.js";
import { generateTemporaryPassword } from "./utils.js";

function participantDetails(value: unknown): { name: string; email: string } {
  if (typeof value !== "object" || value === null ||
      !("name" in value) || typeof value.name !== "string" ||
      !("email" in value) || typeof value.email !== "string") {
    throw new Error("Invalid participant attendance returned by the database.");
  }
  return { name: value.name, email: value.email };
}

export function createSupabaseAuthService(
  admin: SupabaseClient,
  env: NodeJS.ProcessEnv = process.env,
  createAuthClient?: () => SupabaseClient
): AuthService {
  const url = env.SUPABASE_URL;
  const key = env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    throw new Error("Missing SUPABASE_URL or SUPABASE_PUBLISHABLE_KEY in the backend environment.");
  }

  const authClient = createAuthClient ?? (() => createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
  }));

  async function findEvent(slug: string) {
    const { data, error } = await admin.from("events")
      .select("id,share_slug,name,start_at,end_at,location,share_link_active,status")
      .eq("share_slug", slug)
      .eq("share_link_active", true)
      .is("archived_at", null)
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new AuthError(404, "This event link is unavailable.");
    return data;
  }

  async function findStaff(id: string) {
    const { data, error } = await admin.from("staff_users")
      .select("id,email,full_name,role,is_active,must_change_password")
      .eq("id", id)
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  async function verifiedUser(token: string): Promise<User> {
    const { data, error } = await admin.auth.getUser(token);
    if (error || !data.user || (!data.user.is_anonymous && (!data.user.email_confirmed_at || !data.user.email))) {
      if (error && (!error.status || error.status >= 500)) throw error;
      throw new AuthError(401, "Session expired. Please sign in again.");
    }
    return data.user;
  }

  async function requirePasswordLogin(token: string) {
    const { data, error } = await admin.auth.getClaims(token);
    if (error && (!error.status || error.status >= 500)) throw error;
    const amr = data?.claims.amr;
    if (!Array.isArray(amr) ||
        !amr.some((entry: unknown) =>
          typeof entry === "object" && entry !== null && "method" in entry && entry.method === "password")) {
      throw new AuthError(403, "Staff must use dashboard login.");
    }
  }

  function staffUser(staff: { id: string; email: string; full_name: string; role: string; is_active: boolean; must_change_password: boolean }): AuthUser {
    if (!staff.is_active) throw new AuthError(403, "This account is inactive.");
    if (staff.role !== "admin" && staff.role !== "organizer") throw new Error("Unexpected staff role.");
    return {
      id: staff.id, email: staff.email, name: staff.full_name,
      role: staff.role, mustChangePassword: staff.must_change_password
    };
  }

  function result(user: AuthUser, session: Session): LoginResult {
    return { user, session: { accessToken: session.access_token, refreshToken: session.refresh_token } };
  }

  return {
    async joinEvent(email, name, eventId) {
      const event = await findEvent(eventId);
      if (event.status !== "ongoing") {
        throw new AuthError(403, "This event is not currently live. Participation is only available during the event.");
      }
      const { data, error } = await authClient().auth.signInAnonymously();
      if (error) {
        if (error.status === 429) throw new AuthError(429, "Too many requests. Please try again later.");
        throw error;
      }
      if (!data.session || !data.user || !data.user.is_anonymous) {
        throw new Error("Anonymous sign-in did not return a guest session.");
      }
      try {
        const { data: participant, error: membershipError } = await admin.rpc("join_event_guest", {
          p_event_id: event.id, p_auth_user_id: data.user.id, p_email: email, p_name: name
        }).single();
        if (membershipError) throw membershipError;
        const details = participantDetails(participant);
        return result({
          id: data.user.id, name: details.name, email: details.email,
          role: "participant", mustChangePassword: false
        }, data.session);
      } catch (joinError) {
        try {
          const { error: cleanupError } = await admin.auth.admin.deleteUser(data.user.id);
          if (cleanupError) console.error("Could not remove failed guest account:", cleanupError);
        } catch (cleanupError) {
          console.error("Could not remove failed guest account:", cleanupError);
        }
        throw joinError;
      }
    },
    async signIn(email, password) {
      const { data, error } = await authClient().auth.signInWithPassword({ email, password });
      if (error || !data.session || !data.user || data.user.is_anonymous || !data.user.email_confirmed_at) {
        if (error?.status === 429) throw new AuthError(429, "Too many attempts. Please try again later.");
        if (error && (!error.status || error.status >= 500)) throw error;
        throw new AuthError(401, "Invalid email or password.");
      }
      const staff = await findStaff(data.user.id);
      if (!staff) throw new AuthError(403, "This account does not have staff access.");
      return result(staffUser(staff), data.session);
    },
    async currentUser(token, eventId) {
      const user = await verifiedUser(token);
      const staff = user.is_anonymous ? null : await findStaff(user.id);
      if (staff) {
        await requirePasswordLogin(token);
        return staffUser(staff);
      }
      if (!eventId) throw new AuthError(403, "An event is required.");
      const event = await findEvent(eventId);
      
      // For both anonymous and authenticated participants, look up via participant_sessions
      const { data: session, error: sessionError } = await admin.from("participant_sessions")
        .select("participant_id")
        .eq("event_id", event.id)
        .eq("auth_user_id", user.id)
        .order("last_joined_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      
      if (sessionError) throw sessionError;
      if (!session?.participant_id) throw new AuthError(403, "Join this event first.");
      
      // Now fetch the participant details
      const { data: participant, error: participantError } = await admin.from("participants")
        .select("id, name, email")
        .eq("id", session.participant_id)
        .maybeSingle();
      
      if (participantError) throw participantError;
      if (!participant) throw new AuthError(403, "Participant record not found.");
      
      return { 
        id: user.id, 
        name: participant.name,
        email: participant.email,
        role: "participant", 
        mustChangePassword: false 
      };
    },
    async changePassword(token, password) {
      const user = await verifiedUser(token);
      if (user.is_anonymous) throw new AuthError(403, "This account does not have staff access.");
      const staff = await findStaff(user.id);
      if (!staff) throw new AuthError(403, "This account does not have staff access.");
      await requirePasswordLogin(token);
      staffUser(staff);
      if (!staff.must_change_password) throw new AuthError(403, "A password change is not required.");
      const { error: passwordError } = await admin.auth.admin.updateUserById(user.id, { password });
      if (passwordError) {
        if (passwordError.status && passwordError.status < 500) throw new AuthError(400, "The password was rejected. Choose a stronger password.");
        throw passwordError;
      }
      const { data, error } = await admin.from("staff_users").update({ must_change_password: false })
        .eq("id", user.id).eq("is_active", true)
        .select("id,email,full_name,role,is_active,must_change_password").single();
      if (error) throw error;
      return staffUser(data);
    },
    async event(eventId) {
      const event = await findEvent(eventId);
      return {
        id: event.share_slug as string,
        name: event.name as string,
        date: (event.start_at as string).slice(0, 10),
        location: event.location as string,
        shareLinkActive: event.share_link_active as boolean
      };
    },
    async createOrganizerAccount(email, fullName, organizationName, createdByUserId) {
      const lowerEmail = email.toLowerCase();
      
      // Check if organizer already exists
      const { data: existing, error: lookupError } = await admin.from("staff_users")
        .select("id")
        .eq("email", lowerEmail)
        .maybeSingle();
      if (lookupError) throw lookupError;
      if (existing) {
        throw new AuthError(409, "An organizer with this email already exists.");
      }
      
      // Generate temporary password
      const temporaryPassword = generateTemporaryPassword();
      
      // Create Auth user
      const { data: authData, error: authError } = await admin.auth.admin.createUser({
        email: lowerEmail,
        password: temporaryPassword,
        email_confirm: true,
      });
      if (authError) {
        if (authError.status === 422 && authError.message.includes("already exists")) {
          throw new AuthError(409, "An organizer with this email already exists.");
        }
        if (authError.status && authError.status < 500) {
          throw new AuthError(400, "Could not create organizer account. Check your input.");
        }
        throw authError;
      }
      if (!authData.user) {
        throw new Error("Auth user creation returned no user data.");
      }
      
      // Create staff_users record
      const { data: staffData, error: staffError } = await admin.from("staff_users")
        .insert({
          id: authData.user.id,
          email: lowerEmail,
          full_name: fullName,
          organization_name: organizationName || null,
          role: "organizer",
          must_change_password: true,
          created_by: createdByUserId,
        })
        .select("id,email,full_name,organization_name,must_change_password,created_at")
        .single();
      if (staffError) {
        // Try to clean up the Auth user if the staff record creation fails
        try {
          await admin.auth.admin.deleteUser(authData.user.id);
        } catch (cleanupError) {
          console.error("Failed to clean up Auth user after staff record creation failed:", cleanupError);
        }
        if (staffError.code === "23505") {
          throw new AuthError(409, "An organizer with this email already exists.");
        }
        throw staffError;
      }
      
      // Log audit event
      try {
        await admin.from("audit_logs").insert({
          staff_id: createdByUserId,
          action: "CREATE_ORGANIZER",
          entity_type: "organizer",
          entity_id: authData.user.id,
          metadata: {
            email: lowerEmail,
            full_name: fullName,
            organization_name: organizationName,
          },
        });
      } catch (auditError) {
        console.error("Failed to log audit event for organizer creation:", auditError);
      }
      
      return {
        id: authData.user.id,
        email: lowerEmail,
        fullName: fullName,
        organizationName: organizationName || null,
        temporaryPassword,
        mustChangePassword: true,
        createdAt: (staffData.created_at as string),
      };
    }
  };
}
