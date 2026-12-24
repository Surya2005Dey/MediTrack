import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { RegisterForm } from "./register-form";

export const metadata: Metadata = { title: "Create a workspace" };

export default async function RegisterPage() {
  if (await getCurrentUser()) redirect("/dashboard");

  return (
    <div className="card sm:p-8">
      <h1 className="text-2xl font-bold tracking-tight text-balance text-slate-900">Create your pharmacy workspace</h1>
      <p className="mt-1.5 mb-6 text-sm text-slate-500">
        You will be the owner. Add your staff after signing up.
      </p>
      <RegisterForm />
      <p className="mt-6 border-t border-slate-100 pt-5 text-center text-sm text-slate-500">
        Already registered?{" "}
        <Link href="/login" className="link">
          Sign in
        </Link>
      </p>
    </div>
  );
}
