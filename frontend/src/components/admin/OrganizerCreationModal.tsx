"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { copyText } from "@/lib/clipboard";
import { CheckIcon, CopyIcon, UsersIcon } from "../icons";
import { Modal } from "../Modal";
import styles from "../admin.module.css";
import { useAdminStore } from "./AdminStore";

/** The message the admin sends the organizer: where to log in, and with what. */
export function loginDetails(origin: string, person: string, email: string, temporaryPassword: string): string {
  return [
    `Hi ${person}, here are your Event Photo Sharing login details:`,
    "",
    `Log in at: ${origin}/portal`,
    `Email: ${email}`,
    `Temporary password: ${temporaryPassword}`,
    "",
    "You'll be asked to set your own password the first time you log in."
  ].join("\n");
}

/**
 * Shown right after the admin creates an organizer account, or resets an
 * organizer's password: the login email and the temporary password the server made. The password is shown only this once,
 * so the popup stays open (no closing with Escape or a click outside) until the
 * admin ticks that they've saved it.
 */
export function OrganizerCreationModalView() {
  const { organizerCreationModal: created, closeOrganizerCreationModal } = useAdminStore();
  const router = useRouter();
  const [copied, setCopied] = useState<"" | "details" | "password" | "failed">("");
  const [saved, setSaved] = useState(false);

  if (!created) return null;

  const copy = async (what: "details" | "password") => {
    const text = what === "details" ? loginDetails(window.location.origin, created.person, created.email, created.temporaryPassword) : created.temporaryPassword;
    if (await copyText(text)) {
      setCopied(what);
      setSaved(true);
    } else setCopied("failed");
  };

  const isReset = created.kind === "reset";

  const done = () => {
    setCopied("");
    setSaved(false);
    closeOrganizerCreationModal();
    if (!isReset) router.push("/admin/users");
  };

  return (
    <Modal labelledBy="organizer-created-title" onClose={() => {}}>
      <span className={styles.dialogIcon} aria-hidden="true">
        <UsersIcon size={20} />
      </span>
      <h2 id="organizer-created-title" className={styles.dialogTitle}>
        {isReset ? "Password reset" : "Account created"}
      </h2>
      <p className={styles.dialogText}>
        Send these login details to <b>{created.person}</b>. The temporary password is shown only once.{" "}
        {isReset ? "Their old password no longer works. They'll set a new one when they log in." : "They'll set their own password when they first log in."}
      </p>

      <dl className={styles.credentials}>
        <div>
          <dt>Email</dt>
          <dd>{created.email}</dd>
        </div>
        <div>
          <dt>Temporary password</dt>
          <dd className={styles.credentialRow}>
            <code className={styles.passwordValue}>{created.temporaryPassword}</code>
            <button type="button" className={styles.linkCopy} onClick={() => copy("password")} aria-label="Copy temporary password">
              {copied === "password" ? <CheckIcon /> : <CopyIcon />}
            </button>
          </dd>
        </div>
      </dl>

      {copied === "failed" && (
        <p className={styles.dialogError} role="alert">
          Couldn&apos;t copy automatically. Select the password above and copy it.
        </p>
      )}

      <label className={styles.confirmCheck}>
        <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
        I&apos;ve saved or sent the temporary password
      </label>

      <div className={styles.dialogActions}>
        <button type="button" className={styles.btnDark} onClick={() => copy("details")} data-autofocus>
          {copied === "details" ? <CheckIcon /> : <CopyIcon />} {copied === "details" ? "Login details copied" : "Copy login details"}
        </button>
        <button type="button" className={styles.btn} onClick={done} disabled={!saved}>
          Done
        </button>
      </div>
    </Modal>
  );
}
