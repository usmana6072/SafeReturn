"use client";

import React, { useState } from "react";
import { AdminConfirmDialog } from "../../components/admin-confirm-dialog";
import { useAdminToast } from "../../components/admin-toast";
import { AdminButton } from "../../components/admin-ui";

export function AdminFeedbackFixture() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [count, setCount] = useState(0);
  const { showToast } = useAdminToast();
  return <>
    <AdminButton variant="destructive" onClick={() => setOpen(true)}>Open confirmation</AdminButton>
    <output aria-label="Submissions">{count}</output>
    <AdminConfirmDialog isOpen={open} title="Confirm fixture action" message="This action only changes the test fixture."
      variant="danger" loading={busy} onCancel={() => setOpen(false)} onConfirm={() => {
        setCount(value => value + 1);
        setBusy(true);
        setTimeout(() => {
          setBusy(false);
          setOpen(false);
          showToast("Fixture action saved", "success");
        }, 1500);
      }}/>
    <AdminButton variant="outline" onClick={() => showToast("Fixture warning", "warning")}>Show warning</AdminButton>
    <AdminButton variant="outline" onClick={() => showToast("Fixture error", "error")}>Show error</AdminButton>
  </>;
}
