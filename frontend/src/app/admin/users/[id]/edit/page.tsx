"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { PageHeader } from "@/components/admin/AdminShell";
import { useBackTo } from "@/components/admin/useBackTo";
import { useAdminStore } from "@/components/admin/AdminStore";
import { UserFormView } from "@/components/admin/UserFormView";
import { type UserForm } from "@/lib/adminData";
import styles from "@/components/admin/dashboard.module.css";

export default function EditUserPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { getOrganizer, updateOrganizer, deleteOrganizer, notify } = useAdminStore();
  const [deleting, setDeleting] = useState(false);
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

  const handleDelete = async () => {
    if (!confirm(`Are you sure you want to delete ${org.person}? This action cannot be undone.`)) return;
    setDeleting(true);
    try {
      await deleteOrganizer(org.id);
      router.push(back);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not delete organizer.");
      setDeleting(false);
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
      <button
        type="button"
        className={`${styles.btn} ${styles.btnDanger}`}
        onClick={handleDelete}
        disabled={deleting}
        style={{ alignSelf: "flex-start" }}
      >
        {deleting ? "Deleting..." : "Delete user"}
      </button>
    </div>
  );
}
