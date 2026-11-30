"use client";

import Link from "next/link";
import { useAdminStore } from "./AdminStore";
import styles from "./dashboard.module.css";

export function OrganizerCreationModalView() {
  const { organizerCreationModal, closeOrganizerCreationModal } = useAdminStore();

  if (!organizerCreationModal) return null;

  return (
    <div className={styles.modalOverlay} onClick={closeOrganizerCreationModal}>
      <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
        <div className={styles.modalHeader}>
          <h2>Organizer Created Successfully</h2>
          <button
            type="button"
            className={styles.closeButton}
            onClick={closeOrganizerCreationModal}
            aria-label="Close"
          >
            ×
          </button>
        </div>
        <div className={styles.modalContent}>
          <p>
            <strong>{organizerCreationModal.person}</strong> has been created as an event organizer.
          </p>
          <p>NOTE: This temporary password will only be shown once. Make sure to copy it before closing this modal.</p>
          
          <div className={styles.passwordSection}>
            <p className={styles.passwordLabel}>Temporary Password:</p>
            <div className={styles.passwordBox}>
              <code>{organizerCreationModal.temporaryPassword}</code>
              <button
                type="button"
                className={styles.copyButton}
                onClick={() => {
                  navigator.clipboard.writeText(organizerCreationModal.temporaryPassword);
                }}
                aria-label="Copy password"
              >
                Copy
              </button>
            </div>
            <p className={styles.passwordNote}>
              The organizer will be prompted to change this password when they first log in.
            </p>
          </div>
        </div>
        <div className={styles.modalFooter}>
          <Link href="/admin/users" className={styles.button} onClick={closeOrganizerCreationModal}>
            View Users
          </Link>
        </div>
      </div>
    </div>
  );
}
