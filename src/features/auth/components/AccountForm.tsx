"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { updateAccountAction } from "@/features/auth/actions";
import { actionMessage, showPending } from "@/lib/action-message";
import { createBrowserSupabase } from "@/lib/supabase/client";

function shrink(file: File) {
  return new Promise<File>((resolve) => {
    const image = new Image();
    const url = URL.createObjectURL(file);
    image.onload = () => {
      const size = 400;
      const scale = Math.min(1, size / Math.max(image.width, image.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(image.width * scale);
      canvas.height = Math.round(image.height * scale);
      canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => {
        URL.revokeObjectURL(url);
        resolve(blob ? new File([blob], "avatar.jpg", { type: "image/jpeg" }) : file);
      }, "image/jpeg", 0.8);
    };
    image.onerror = () => resolve(file);
    image.src = url;
  });
}

export default function AccountForm({ name, email, phone, avatar }: { name: string; email: string; phone: string; avatar: string }) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [saved, setSaved] = useState(false);
  const [preview, setPreview] = useState(avatar);
  const [file, setFile] = useState<File | null>(null);
  const submitting = useRef(false);
  const letter = (name || email || "A").slice(0, 1).toUpperCase();

  return (
    <form
      className="mt-6"
      onSubmit={async (event) => {
        event.preventDefault();
        if (submitting.current) return;
        submitting.current = true;
        showPending(() => {
          setSaving(true);
          setErrorMessage("");
          setSaved(false);
        });
        try {
          const form = new FormData(event.currentTarget);
          if (file) {
            const small = await shrink(file);
            const supabase = createBrowserSupabase();
            const { data: { user } } = await supabase.auth.getUser();
            if (!user) {
              setErrorMessage("Not signed in");
              return;
            }
            const path = `${user.id}/avatar-${Date.now()}.jpg`;
            const { error } = await supabase.storage.from("product-images").upload(path, small, { contentType: "image/jpeg" });
            if (error) {
              setErrorMessage(error.message || "Could not upload the photo.");
              return;
            }
            form.set("avatar_url", supabase.storage.from("product-images").getPublicUrl(path).data.publicUrl);
          }
          const result = await updateAccountAction(form);
          if (!result.ok) {
            setErrorMessage(result.message);
            return;
          }
          setSaved(true);
          setFile(null);
          router.refresh();
          window.setTimeout(() => setSaved(false), 2500);
        } catch (error) {
          setErrorMessage(actionMessage(error, "Could not save your account."));
        } finally {
          submitting.current = false;
          setSaving(false);
        }
      }}
    >
      <label className="flex cursor-pointer flex-col items-center gap-2 border-b border-zinc-200 pb-6">
        {preview ? (
          <img src={preview} alt="" className="h-16 w-16 rounded-full object-cover" />
        ) : (
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[#635BFF] text-2xl font-semibold text-white">{letter}</span>
        )}
        <span className="text-sm text-zinc-500">Change profile photo</span>
        <input
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(event) => {
            const next = event.target.files?.[0];
            if (!next) return;
            setFile(next);
            setPreview(URL.createObjectURL(next));
          }}
        />
      </label>
      <label className="mt-5 block border-b border-zinc-200 pb-3">
        <span className="text-sm text-zinc-500">Full name</span>
        <input name="full_name" defaultValue={name} className="mt-1 w-full bg-transparent text-base font-medium outline-none" />
      </label>
      <label className="mt-5 block border-b border-zinc-200 pb-3">
        <span className="text-sm text-zinc-500">Email address</span>
        <input value={email} readOnly className="mt-1 w-full bg-transparent text-base font-medium text-zinc-700 outline-none" />
      </label>
      <label className="mt-5 block border-b border-zinc-200 pb-3">
        <span className="text-sm text-zinc-500">Phone number</span>
        <input name="phone" defaultValue={phone} placeholder="+234" className="mt-1 w-full bg-transparent text-base font-medium outline-none" />
      </label>
      {errorMessage ? <p className="mt-4 text-sm text-rose-600" role="alert">{errorMessage}</p> : null}
      {saved ? <p className="mt-4 text-sm text-emerald-700" role="status">Changes saved.</p> : null}
      <button type="submit" disabled={saving} className="mt-6 h-11 w-full rounded-lg bg-zinc-950 text-sm font-semibold text-white disabled:opacity-60">
        {saving ? "Saving changes…" : "Save Changes"}
      </button>
    </form>
  );
}
