"use client";

import { useState } from "react";
import pkg from "../../package.json";
import { supabase } from "@/lib/supabase";
import { ConfirmSheet, failure, useUi } from "./ui";

/** The account items only: Username, email, Log out, Delete account and the app version. */
export function MoreTab({ username, email, onLoggedOut }: { username: string; email: string; onLoggedOut: () => void }) {
  const { banner } = useUi();
  const [deleting, setDeleting] = useState(false);

  async function logout() {
    await supabase.auth.signOut();
    onLoggedOut();
  }

  async function deleteAccount() {
    banner(null);
    const { error } = await supabase.rpc("delete_account");
    setDeleting(false);
    if (error) return banner(failure(error, () => void deleteAccount()));
    await supabase.auth.signOut();
    onLoggedOut();
  }

  return (
    <div className="content">
      <section className="card" aria-label="Account">
        <div className="row"><span className="muted">Username</span><strong className="mono">{username}</strong></div>
        <div className="row"><span className="muted">Email</span><span className="wrap-any end">{email}</span></div>
      </section>
      <button type="button" className="btn secondary block" onClick={() => void logout()}>Log out</button>
      <button type="button" className="btn destructive block" onClick={() => setDeleting(true)}>Delete account</button>
      <p className="muted small center">MyAmbagan v{pkg.version}</p>

      {deleting && (
        <ConfirmSheet
          title="Delete your account?"
          body={`Your email and password are removed and you can never log in again. Your Username “${username}” is retired for good and stays visible in past Audit logs and Bills. You are removed from every Room. This cannot be undone.`}
          confirmLabel="Delete account"
          word="DELETE"
          destructive
          onCancel={() => setDeleting(false)}
          onConfirm={deleteAccount}
        />
      )}
    </div>
  );
}
