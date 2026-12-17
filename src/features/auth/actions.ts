'use server';

import { createServerSupabase } from '@/lib/supabase/server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

type AuthFailure = { ok: false; message: string };

export async function loginAction(formData: FormData): Promise<AuthFailure> {
  const supabase = await createServerSupabase();

  const { error } = await supabase.auth.signInWithPassword({
    email: formData.get('email') as string,
    password: formData.get('password') as string,
  });

  if (error) return { ok: false, message: error.message || "Could not sign in. Try again." };

  revalidatePath('/', 'layout');
  redirect('/dashboard');
}

export async function registerAction(formData: FormData): Promise<AuthFailure> {
  const supabase = await createServerSupabase();

  const { error } = await supabase.auth.signUp({
    email: formData.get('email') as string,
    password: formData.get('password') as string,
    options: {
      data: {
        full_name: formData.get('full_name') as string,
        phone: formData.get('phone') as string,
      },
    },
  });

  if (error) return { ok: false, message: error.message || "Could not create the account. Try again." };

  revalidatePath('/', 'layout');
  redirect('/dashboard');
}

export async function logoutAction(): Promise<AuthFailure> {
  const supabase = await createServerSupabase();
  const { error } = await supabase.auth.signOut();
  if (error) return { ok: false, message: "Could not sign out. Try again." };
  revalidatePath('/', 'layout');
  redirect('/login');
}

export async function forgotPasswordAction(formData: FormData): Promise<{ success: true; message: string } | { success: false; message: string }> {
  const supabase = await createServerSupabase();
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';

  const { error } = await supabase.auth.resetPasswordForEmail(
    formData.get('email') as string,
    { redirectTo: `${appUrl}/reset-password` },
  );

  if (error) return { success: false, message: error.message || "Could not send the reset email." };
  return { success: true, message: 'Check your email for a reset link' };
}

export async function updateAccountAction(formData: FormData): Promise<{ ok: true } | AuthFailure> {
  const supabase = await createServerSupabase();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, message: "Not signed in" };
  const fullName = String(formData.get("full_name") || "").trim();
  const phone = String(formData.get("phone") || "").trim();
  const avatarUrl = String(formData.get("avatar_url") || "").trim();
  const avatar = avatarUrl || (user.user_metadata?.avatar_url as string | undefined) || "";
  const { error } = await supabase.auth.updateUser({
    data: { full_name: fullName, phone, avatar_url: avatar },
  });
  if (error) return { ok: false, message: error.message || "Could not save your account." };
  revalidatePath("/account");
  revalidatePath("/dashboard");
  return { ok: true };
}
