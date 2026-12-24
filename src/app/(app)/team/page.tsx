import type { Metadata } from "next";
import { asc, eq } from "drizzle-orm";
import { UserPlus } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, PageHeader } from "@/components/ui";
import { users } from "@/db/schema";
import { requireOwner } from "@/lib/auth";
import { db } from "@/lib/db";
import { addMember, resetMemberPassword, setMemberActive } from "./actions";

export const metadata: Metadata = { title: "Team" };

export default async function TeamPage() {
  const owner = await requireOwner();
  // only what the table shows: never the password hash
  const members = await db()
    .select({ id: users.id, name: users.name, email: users.email, role: users.role, active: users.active })
    .from(users)
    .where(eq(users.pharmacyId, owner.pharmacyId))
    .orderBy(asc(users.createdAt));

  return (
    <>
      <PageHeader
        title="Team"
        description="Staff can sell, receive stock and see alerts. Only owners see costs and reports."
      />

      <div className="card mb-6">
        <h2 className="card-title mb-4">Add a team member</h2>
        <ActionForm
          action={addMember}
          className="grid grid-cols-1 items-end gap-4 wrap-anywhere sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_10rem_auto]"
        >
          <Field label="Name">
            <input name="name" required minLength={2} maxLength={80} className="input" />
          </Field>
          <Field label="Email">
            <input name="email" type="email" required maxLength={200} className="input" />
          </Field>
          <Field label="Role">
            <select name="role" defaultValue="staff" className="input">
              <option value="staff">Staff</option>
              <option value="owner">Owner</option>
            </select>
          </Field>
          <div>
            <SubmitButton>
              <UserPlus className="size-4" aria-hidden />
              Add member
            </SubmitButton>
          </div>
        </ActionForm>
      </div>

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Role</th>
              <th>Status</th>
              <th>Manage</th>
            </tr>
          </thead>
          <tbody>
            {members.map((m) => {
              const id = m.id;
              const self = id === owner.userId;
              return (
                <tr key={id}>
                  <td>
                    <div className="flex items-center gap-3">
                      <span
                        aria-hidden
                        className={`flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold uppercase ${
                          m.active ? "bg-teal-50 text-teal-800" : "bg-slate-100 text-slate-500"
                        }`}
                      >
                        {m.name.trim().charAt(0)}
                      </span>
                      <div>
                        <p className="font-medium whitespace-nowrap">
                          {m.name} {self && <span className="text-slate-500">(you)</span>}
                        </p>
                        <p className="text-xs text-slate-500">{m.email}</p>
                      </div>
                    </div>
                  </td>
                  <td className="capitalize">{m.role}</td>
                  <td>
                    <span className={m.active ? "badge-green" : "badge-gray"}>
                      {m.active ? "Active" : "Disabled"}
                    </span>
                  </td>
                  <td>
                    {self ? (
                      <span className="text-xs text-slate-500">—</span>
                    ) : (
                      <div className="flex flex-wrap items-start gap-2 sm:flex-nowrap">
                        {/* result messages wrap instead of stretching the column */}
                        <ActionForm action={setMemberActive} className="max-w-56 space-y-2">
                          <input type="hidden" name="userId" value={id} />
                          <input type="hidden" name="active" value={String(!m.active)} />
                          <SubmitButton
                            className={
                              m.active ? "btn-danger" : "btn-secondary min-h-9 px-3 py-1.5"
                            }
                          >
                            {m.active ? "Disable" : "Enable"}
                          </SubmitButton>
                        </ActionForm>
                        <ActionForm
                          action={resetMemberPassword}
                          className="max-w-56 space-y-2 wrap-anywhere"
                        >
                          <input type="hidden" name="userId" value={id} />
                          <SubmitButton className="btn-secondary min-h-9 px-3 py-1.5 whitespace-nowrap">
                            Reset password
                          </SubmitButton>
                        </ActionForm>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
