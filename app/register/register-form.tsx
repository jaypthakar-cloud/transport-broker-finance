"use client";

import { useActionState, useState } from "react";
import { registerAction, type RegisterState } from "@/app/auth-actions";
import { word } from "@/lib/finance/words";
import type { Language } from "@/lib/finance/translations";

const INPUT =
  "min-h-14 w-full rounded-xl border-2 border-slate-300 bg-white px-4 text-base text-slate-900 outline-none focus:border-blue-600 focus:ring-4 focus:ring-blue-100";

const INITIAL: RegisterState = { error: null };

export function RegisterForm({ language }: { language: Language }) {
  const [state, formAction, pending] = useActionState(registerAction, INITIAL);
  const [companyName, setCompanyName] = useState("");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  return (
    <form action={formAction} noValidate className="mt-5 space-y-4">
      {state.error ? (
        <div
          role="alert"
          className="rounded-xl border-2 border-red-300 bg-red-50 px-4 py-4 text-lg font-semibold leading-snug text-red-800"
        >
          {word(state.error, language)}
        </div>
      ) : null}

      <label className="block">
        <span className="mb-1 block text-base font-semibold text-slate-800">
          {word("register_company", language)}
        </span>
        <input
          name="organizationName"
          value={companyName}
          onChange={(e) => setCompanyName(e.target.value)}
          onBlur={() => setCompanyName((value) => value.trim())}
          autoComplete="organization"
          className={INPUT}
        />
      </label>

      <label className="block">
        <span className="mb-1 block text-base font-semibold text-slate-800">
          {word("register_your_name", language)}
        </span>
        <input
          name="fullName"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          onBlur={() => setFullName((value) => value.trim())}
          autoComplete="name"
          className={INPUT}
        />
      </label>

      <label className="block">
        <span className="mb-1 block text-base font-semibold text-slate-800">
          {word("register_email", language)}
        </span>
        <input
          name="email"
          type="email"
          inputMode="email"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          onBlur={() => setEmail((value) => value.trim().toLowerCase())}
          autoComplete="email"
          className={INPUT}
        />
      </label>

      <label className="block">
        <span className="mb-1 block text-base font-semibold text-slate-800">
          {word("register_password", language)}
        </span>
        <span className="mb-1 block text-base text-slate-600">
          {word("register_password_hint", language)}
        </span>
        <div className="relative">
          <input
            name="password"
            type={showPassword ? "text" : "password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            className={`${INPUT} pr-24`}
          />
          <button
            type="button"
            onClick={() => setShowPassword((shown) => !shown)}
            aria-label={
              showPassword
                ? word("register_hide_password", language)
                : word("register_show_password", language)
            }
            className="absolute inset-y-1 right-1 min-h-[44px] min-w-[76px] rounded-lg px-3 text-base font-semibold text-blue-700 hover:bg-blue-50"
          >
            {showPassword
              ? word("register_hide_password", language)
              : word("register_show_password", language)}
          </button>
        </div>
      </label>

      <button
        type="submit"
        disabled={pending}
        aria-busy={pending}
        className="min-h-14 w-full rounded-xl bg-blue-700 px-5 text-xl font-bold text-white shadow-sm hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-blue-400"
      >
        {pending ? word("register_creating", language) : word("register_submit", language)}
      </button>
    </form>
  );
}
