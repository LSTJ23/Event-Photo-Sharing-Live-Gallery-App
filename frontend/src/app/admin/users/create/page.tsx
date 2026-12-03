"use client";

import { PageHeader } from "@/components/admin/AdminShell";
import { useBackTo } from "@/components/admin/useBackTo";
import { useAdminStore } from "@/components/admin/AdminStore";
import { UserFormView } from "@/components/admin/UserFormView";
import { type UserForm } from "@/lib/adminData";
import styles from "@/components/admin/dashboard.module.css";

export default function CreateUserPage() {
  const { createOrganizer, notify } = useAdminStore();
  const back = useBackTo("/admin");
  
  const handleSubmit = async (form: UserForm) => {
    try {
      await createOrganizer(form);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not create organizer.");
    }
  };

  return (
    <div className={styles.centered}>
      <PageHeader title="Create User" back={back} subtitle="Add an event organizer. A temporary password is made for them when you create the account. You'll see it once, so you can send it to them." />
      <UserFormView
        initial={{ org: "", person: "", email: "" }}
        submitLabel="Create user"
        cancelHref={back}
        onSubmit={handleSubmit}
      />
    </div>
  );
}
