"use client";

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type RefObject,
} from "react";
import { FormValidationDialog } from "./FormValidationDialog";
import {
  WORKER_ROLES,
  loadWorkerPrivate,
  normalizeCnic,
  type Worker,
  type WorkerFields,
  type WorkerPrivate,
  validateWorker,
} from "@/lib/workers";
import { validateWorkerPhoto } from "@/lib/worker-photos";

const field =
  "mt-1 min-h-11 w-full rounded-xl border border-line bg-paper px-3";
type PrivateFields = {
  cnic: string | null;
  front: File | null;
  back: File | null;
};

function FilePicker({
  label,
  file,
  saved,
  inputRef,
  onChange,
  onClear,
}: {
  label: string;
  file: File | null;
  saved: boolean;
  inputRef: RefObject<HTMLInputElement | null>;
  onChange: (file: File | null) => void;
  onClear: () => void;
}) {
  return (
    <div className="rounded-xl border border-dashed border-line p-3 text-center text-sm">
      <label className="block cursor-pointer rounded-lg py-1 hover:bg-ground">
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png"
          onChange={(event) => onChange(event.target.files?.[0] ?? null)}
          className="sr-only"
        />
        <span aria-hidden="true">⇧</span>
        <span className="mt-1 block font-medium">{label}</span>
        <span className="mt-1 block text-xs text-muted">
          JPG/PNG · max 5 MB
        </span>
      </label>
      {(file || saved) && (
        <div className="mt-2 flex items-center justify-center gap-2 text-xs text-berseem-deep">
          <span className="max-w-[13rem] truncate">
            {file ? file.name : "Pehle se saved"}
          </span>
          {file && (
            <button
              type="button"
              onClick={onClear}
              className="grid h-6 w-6 shrink-0 place-items-center rounded-full border border-line bg-paper text-base leading-none hover:border-udhaar hover:text-udhaar"
              aria-label={`${label} ki selected tasveer hata dein`}
              title="Selected image hata dein"
            >
              ×
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function WorkerFormDrawer({
  worker,
  owner,
  today,
  busy,
  onCancel,
  onSave,
}: {
  worker: Worker | null;
  owner: boolean;
  today: string;
  busy: boolean;
  onCancel: () => void;
  onSave: (
    fields: WorkerFields,
    privateFields: PrivateFields | null,
    photo: File | null,
  ) => void;
}) {
  const known =
    worker && (WORKER_ROLES as readonly string[]).includes(worker.role ?? "")
      ? (worker.role ?? "Mulazim")
      : worker
        ? "__custom"
        : "Mulazim";
  const [role, setRole] = useState(known),
    [custom, setCustom] = useState(
      role === "__custom" ? (worker?.role ?? "") : "",
    ),
    [problems, setProblems] = useState<string[]>([]);
  const [photo, setPhoto] = useState<File | null>(null),
    [front, setFront] = useState<File | null>(null),
    [back, setBack] = useState<File | null>(null),
    [privateRecord, setPrivateRecord] = useState<WorkerPrivate | null>(null);
  const formRef = useRef<HTMLFormElement>(null),
    photoInputRef = useRef<HTMLInputElement>(null),
    frontInputRef = useRef<HTMLInputElement>(null),
    backInputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
    };
  }, []);
  useEffect(() => {
    if (owner && worker)
      void loadWorkerPrivate(worker.id)
        .then(setPrivateRecord)
        .catch(() => setPrivateRecord(null));
  }, [owner, worker]);
  const clearFile = (
    setter: (file: File | null) => void,
    ref: RefObject<HTMLInputElement | null>,
  ) => {
    setter(null);
    if (ref.current) ref.current.value = "";
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const values = Object.fromEntries(
      new FormData(event.currentTarget).entries(),
    ) as Record<string, string>;
    values.role = role === "__custom" ? custom : role;
    try {
      const fields = validateWorker(values, today),
        cnic = owner ? normalizeCnic(values.cnic ?? "") : null;
      const photoProblems = [
        ["Worker photo", photo],
        ["CNIC front photo", front],
        ["CNIC back photo", back],
      ].flatMap(([label, file]) =>
        file instanceof File && validateWorkerPhoto(file)
          ? [`${label}: ${validateWorkerPhoto(file)}`]
          : [],
      );
      if (photoProblems.length) throw new RangeError(photoProblems.join("\n"));
      onSave(fields, owner ? { cnic, front, back } : null, photo);
    } catch (error) {
      setProblems(
        String(error instanceof Error ? error.message : error).split("\n"),
      );
    }
  };
  return (
    <div
      className="fixed inset-0 z-50 bg-ink/50 sm:flex sm:justify-end"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onCancel();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label={worker ? "Mulazim edit karein" : "Naya mulazim"}
        className="ml-auto flex h-full w-full max-w-xl flex-col bg-paper shadow-2xl"
      >
        <header className="flex items-center justify-between border-b border-line px-5 py-4">
          <h2 className="font-display text-xl font-bold">
            {worker ? "Mulazim edit karein" : "Naya mulazim"}
          </h2>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="min-h-11 min-w-11 rounded-xl border border-line text-xl"
            aria-label="Form band karein"
          >
            ×
          </button>
        </header>
        <form
          ref={formRef}
          noValidate
          onSubmit={submit}
          className="min-h-0 flex-1 overflow-y-auto p-5"
        >
          <div className="grid gap-4">
            <div className="text-center text-sm font-semibold">
              1 · Tasveer{" "}
              <span className="font-normal text-muted">optional</span>
              <label className="mx-auto mt-2 flex min-h-24 max-w-sm cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-line bg-ground px-4 text-center hover:border-berseem hover:bg-berseem-soft">
                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/jpeg,image/png"
                  capture="environment"
                  onChange={(event) =>
                    setPhoto(event.target.files?.[0] ?? null)
                  }
                  className="sr-only"
                />
                <span className="rounded-lg border border-line bg-paper px-3 py-2">
                  Tasveer chunein
                </span>
                <span className="mt-2 text-xs font-normal text-muted">
                  Camera ya gallery · JPG/PNG · max 5 MB
                </span>
              </label>
              {photo && (
                <div className="mt-2 flex items-center justify-center gap-2 text-xs text-berseem-deep">
                  <span className="max-w-[16rem] truncate">{photo.name}</span>
                  <button
                    type="button"
                    onClick={() => clearFile(setPhoto, photoInputRef)}
                    className="grid h-6 w-6 place-items-center rounded-full border border-line bg-paper text-base leading-none hover:border-udhaar hover:text-udhaar"
                    aria-label="Selected worker photo hata dein"
                    title="Selected image hata dein"
                  >
                    ×
                  </button>
                </div>
              )}
            </div>
            <p className="rounded-lg bg-berseem-soft px-3 py-2 text-sm font-semibold text-berseem-deep">
              Worker ID: {worker ? `W-${String(worker.staff_no).padStart(4, "0")} · permanent` : "milega save ke baad"}
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="text-sm font-semibold">
                2 · Naam <span className="text-udhaar">zaroori</span>
                <input
                  name="name"
                  required
                  minLength={2}
                  maxLength={60}
                  defaultValue={worker?.name ?? ""}
                  onChange={(event) => {
                    event.currentTarget.value = event.currentTarget.value
                      .replace(/[^\p{L}\s.'-]/gu, "")
                      .slice(0, 60);
                  }}
                  placeholder="Imran Ali"
                  className={field}
                />
              </label>
              <label className="text-sm font-semibold">
                3 · Phone <span className="text-udhaar">zaroori</span>
                <input
                  name="phone"
                  required
                  type="tel"
                  inputMode="numeric"
                  pattern="03[0-9]{9}"
                  maxLength={11}
                  defaultValue={worker?.phone ?? ""}
                  onChange={(event) => {
                    event.currentTarget.value = event.currentTarget.value
                      .replace(/\D/g, "")
                      .slice(0, 11);
                  }}
                  placeholder="03001234567"
                  className={field}
                />
                <span className="mt-1 block text-xs font-normal text-muted">
                  Sirf 11 digits, misal 03001234567.
                </span>
              </label>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="text-sm font-semibold">
                4 · Email{" "}
                <span className="font-normal text-muted">optional</span>
                <input
                  name="email"
                  type="email"
                  defaultValue={worker?.email ?? ""}
                  placeholder="naam@gmail.com"
                  className={field}
                />
              </label>
              <label className="text-sm font-semibold">
                6 · Joining date <span className="text-udhaar">zaroori</span>
                <input
                  name="joined_on"
                  type="date"
                  max={today}
                  required
                  defaultValue={worker?.joined_on ?? today}
                  className={field}
                />
              </label>
            </div>
            <label className="text-sm font-semibold">
              Pata <span className="font-normal text-muted">optional</span>
              <input
                name="address"
                maxLength={150}
                defaultValue={worker?.address ?? ""}
                placeholder="Chak 64, Khanewal"
                className={field}
              />
            </label>
            <label className="text-sm font-semibold">
              Kaam ki tafseel <span className="font-normal text-muted">optional</span>
              <textarea name="duties" maxLength={300} defaultValue={worker?.duties ?? ""} className={field} />
            </label>
            <label className="text-sm font-semibold">
              Hangami rabta <span className="font-normal text-muted">optional</span>
              <input name="emergency_contact" maxLength={120} defaultValue={worker?.emergency_contact ?? ""} className={field} />
            </label>
            <fieldset>
              <legend className="text-sm font-semibold">
                5 · Kaam (badge) <span className="text-udhaar">zaroori</span>
              </legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {WORKER_ROLES.map((item) => (
                  <button
                    type="button"
                    key={item}
                    onClick={() => setRole(item)}
                    className={`min-h-9 rounded-lg border px-3 text-sm font-semibold ${role === item ? "border-berseem bg-berseem-soft" : "border-line"}`}
                  >
                    {item}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setRole("__custom")}
                  className={`min-h-9 rounded-lg border px-3 text-sm font-semibold ${role === "__custom" ? "border-berseem bg-berseem-soft" : "border-line"}`}
                >
                  + Aur
                </button>
              </div>
              {role === "__custom" && (
                <input
                  value={custom}
                  onChange={(event) => setCustom(event.target.value)}
                  maxLength={30}
                  placeholder="Naya kaam"
                  className={field}
                />
              )}
            </fieldset>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="text-sm font-semibold">
                7 · Mahana tankhwah <span className="text-udhaar">zaroori</span>
                <input
                  name="monthly_salary"
                  required
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={10}
                  defaultValue={worker?.monthly_salary ?? ""}
                  onChange={(event) => {
                    event.currentTarget.value = event.currentTarget.value
                      .replace(/\D/g, "")
                      .slice(0, 10);
                  }}
                  placeholder="25000"
                  className={field}
                />
                <span className="mt-1 block text-xs font-normal text-muted">
                  Owner khud tay karein; role ya joining date se auto nahi
                  banti.
                </span>
              </label>
              {owner && (
                <label className="text-sm font-semibold">
                  8 · CNIC number{" "}
                  <span className="font-normal text-muted">optional</span>
                  <input
                    name="cnic"
                    inputMode="numeric"
                    maxLength={15}
                    defaultValue={privateRecord?.cnic ?? ""}
                    onChange={(event) => {
                      event.currentTarget.value = event.currentTarget.value
                        .replace(/[^0-9-]/g, "")
                        .slice(0, 15);
                    }}
                    placeholder="36302-1234567-1"
                    className={field}
                  />
                </label>
              )}
            </div>
            {owner && (
              <fieldset>
                <legend className="text-sm font-semibold">
                  9 · CNIC tasveer{" "}
                  <span className="font-normal text-muted">optional</span>
                </legend>
                <div className="mt-2 grid gap-3 sm:grid-cols-2">
                  <FilePicker
                    label="Saamne (front)"
                    file={front}
                    saved={Boolean(privateRecord?.cnic_front_path)}
                    inputRef={frontInputRef}
                    onChange={setFront}
                    onClear={() => clearFile(setFront, frontInputRef)}
                  />
                  <FilePicker
                    label="Peeche (back)"
                    file={back}
                    saved={Boolean(privateRecord?.cnic_back_path)}
                    inputRef={backInputRef}
                    onChange={setBack}
                    onClear={() => clearFile(setBack, backInputRef)}
                  />
                </div>
                <p className="mt-2 rounded-lg bg-haldi-soft px-3 py-2 text-xs text-haldi-ink">
                  CNIC sirf owner dekh sakta hai. List aur PDF mein nahi aata.
                </p>
              </fieldset>
            )}
          </div>
        </form>
        <footer className="flex gap-3 border-t border-line p-4">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="min-h-11 flex-1 rounded-xl border border-line font-semibold"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => formRef.current?.requestSubmit()}
            disabled={busy}
            className="min-h-11 flex-1 rounded-xl bg-berseem font-bold text-white disabled:opacity-50"
          >
            {busy ? "Save ho raha hai…" : "✓ Mulazim save karein"}
          </button>
        </footer>
        {problems.length > 0 && (
          <FormValidationDialog
            title="Mulazim save nahi hua"
            problems={problems}
            onClose={() => setProblems([])}
          />
        )}
      </section>
    </div>
  );
}
