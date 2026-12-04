"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { TrashIcon } from "@/components/icons";
import { PageHeader } from "@/components/admin/AdminShell";
import { useBackTo } from "@/components/admin/useBackTo";
import { useAdminStore } from "@/components/admin/AdminStore";
import { UserFormView } from "@/components/admin/UserFormView";
import { type UserForm } from "@/lib/adminData";
import styles from "@/components/admin/dashboard.module.css";

/**
 * Edit an organizer: their names, then an Account card to reset their password
 * (a new temporary password, shown once) or delete the account.
 */
export default function EditUserPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { getOrganizer, updateOrganizer, deleteOrganizer, resetOrganizerPassword, notify } = useAdminStore();
  const [confirming, setConfirming] = useState<"reset" | "delete" | null>(null);
  const [busy, setBusy] = useState(false);
  const org = getOrganizer(id);
  const back = useBackTo("/admin/users");

  if (!org) {
    return (
      <>
        <PageHeader title="User not found" back={back} subtitle="The account may have been deleted, or the link is wrong." />
        <Link href={back} className={styles.btn} style={{ alignSelf: "flex-start" }}>
          Go back
        </Link>
      </>
    );
  }

  const handleSubmit = async (form: UserForm) => {
    try {
      await updateOrganizer(org.id, form);
      router.push(back);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not save changes.");
    }
  };

  const handleReset = async () => {
    setConfirming(null);
    setBusy(true);
    try {
      await resetOrganizerPassword(org.id);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not reset the password.");
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    setConfirming(null);
    setBusy(true);
    try {
      await deleteOrganizer(org.id);
      router.push(back);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not delete organizer.");
      setBusy(false);
    }
  };

  return (
    <div className={styles.centered}>
      <PageHeader title="Edit User" back={back} subtitle={org.org} />
      <UserFormView
        initial={{ org: org.org, person: org.person, email: org.email }}
        editingId={org.id}
        submitLabel="Save changes"
        cancelHref={back}
        onSubmit={handleSubmit}
      />

      <section className={styles.card} aria-labelledby="account-title">
        <h2 id="account-title" className={styles.cardTitle}>
          Account
        </h2>
        <div className={styles.accountRow}>
          <div>
            <b>Login email</b>
            <p>{org.email}</p>
          </div>
          <span className={`${styles.pill} ${org.status === "invited" ? styles.pillWarn : styles.pillGood}`}>
            {org.status === "invited" ? "Not logged in yet" : "Active"}
          </span>
        </div>
        <div className={styles.accountRow}>
          <div>
            <b>Reset password</b>
            <p>Make a new temporary password to send them. Their current password stops working.</p>
          </div>
          <button type="button" className={styles.btn} onClick={() => setConfirming("reset")} disabled={busy}>
            Reset password
          </button>
        </div>
        <div className={styles.accountRow}>
          <div>
            <b>Delete user</b>
            <p>They won&apos;t be able to log in anymore. This can&apos;t be undone.</p>
          </div>
          <button type="button" className={`${styles.btn} ${styles.deleteSoft}`} onClick={() => setConfirming("delete")} disabled={busy}>
            <TrashIcon size={15} /> Delete user
          </button>
        </div>
      </section>

      {confirming === "reset" && (
        <ConfirmDialog
          title={`Reset ${org.person}'s password?`}
          text="You'll get a new temporary password to send them. Their current password stops working right away."
          confirmLabel="Reset password"
          onClose={() => setConfirming(null)}
          onConfirm={handleReset}
        />
      )}
      {confirming === "delete" && (
        <ConfirmDialog
          title={`Delete ${org.person}?`}
          text="They won't be able to log in anymore. This can't be undone."
          confirmLabel="Delete user"
          danger
          icon={<TrashIcon size={20} />}
          onClose={() => setConfirming(null)}
          onConfirm={handleDelete}
        />
      )}
    </div>
  );
}
