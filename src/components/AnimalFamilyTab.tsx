"use client";

import Image from "next/image";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { animalAge } from "@/lib/animal-life";
import { animalFamilyCandidates, animalFamilyCategory, animalFamilyStatus, type AnimalFamilyChild, type AnimalParentRole } from "@/lib/animal-family";
import { friendlyError } from "@/lib/errors";
import { signedAnimalPhotoUrl } from "@/lib/animal-photos";
import type { Animal } from "@/lib/farm-data";

function FamilyPhoto({ animal, size }: { animal: Animal; size: "large" | "small" }) {
  const photo = useQuery({
    queryKey: ["animal-photo-url", animal.id, animal.photo_path],
    queryFn: () => signedAnimalPhotoUrl(animal.photo_path!),
    enabled: Boolean(animal.photo_path),
    staleTime: 50 * 60 * 1000,
  });
  const box = size === "large" ? "h-[120px] w-[120px] rounded-full border-4 border-white" : "h-[84px] w-[84px] rounded-[10px]";
  return <div className={`relative grid shrink-0 place-items-center overflow-hidden bg-[#e4efe7] text-center text-xs font-semibold text-[#1f3a2e] ${box}`}>
    {photo.data
      ? <Image src={photo.data} alt={`${animal.tag} ki tasveer`} fill unoptimized sizes={size === "large" ? "120px" : "84px"} className="object-cover" />
      : <span className="px-2">{photo.isLoading ? "Photo…" : `Photo${size === "large" ? ` of ${animal.tag}` : ""}`}</span>}
  </div>;
}

function animalGender(animal: Animal) { return animal.sex === "female" ? "Mada" : "Nar"; }
function animalDetails(animal: Animal, today: string) {
  return `${animalGender(animal)} · ${animalFamilyCategory(animal)} · ${animalAge(animal, today)}`;
}

export default function AnimalFamilyTab({
  animal, animals, today, breedingStatus, childRelations, canEdit, busy, onAdd, onRemove,
}: {
  animal: Animal; animals: Animal[]; today: string; breedingStatus?: string; childRelations: AnimalFamilyChild[]; canEdit: boolean; busy: boolean;
  onAdd: (child: Animal, note: string) => Promise<void>;
  onRemove: (child: Animal, role: AnimalParentRole) => Promise<void>;
}) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [removingId, setRemovingId] = useState("");
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLFormElement>(null);
  const dialogWasOpen = useRef(false);
  const existingChildIds = useMemo(() => new Set(childRelations.map(({ animal: child }) => child.id)), [childRelations]);
  const candidates = useMemo(() => animalFamilyCandidates(animal, animals, existingChildIds), [animal, animals, existingChildIds]);
  const results = candidates.filter((child) => child.tag.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())).slice(0, 100);
  const selected = candidates.find((child) => child.id === selectedId) ?? null;
  const status = animalFamilyStatus(animal, breedingStatus);

  useEffect(() => {
    if (dialogOpen) { dialogWasOpen.current = true; return; }
    if (dialogWasOpen.current) { dialogWasOpen.current = false; addButtonRef.current?.focus(); }
  }, [dialogOpen]);

  const closeDialog = () => {
    setDialogOpen(false); setSearch(""); setSelectedId(""); setNote(""); setError("");
  };
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    if (!selected) { setError("Pehle bachcha chunein."); return; }
    setError("");
    try { await onAdd(selected, note.trim()); closeDialog(); }
    catch (failure) { setError(friendlyError(failure)); }
  };
  const remove = async (child: AnimalFamilyChild) => {
    if (busy || !child.removable || !window.confirm(`${child.animal.tag} ka child relation hata dein?`)) return;
    setRemovingId(child.animal.id); setError("");
    try { await onRemove(child.animal, child.role); }
    catch (failure) { setError(friendlyError(failure)); }
    finally { setRemovingId(""); }
  };

  return <>
    <section className="rounded-xl border border-line bg-paper p-3 sm:p-4" aria-labelledby="animal-family-title">
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div><h2 id="animal-family-title" className="text-lg font-bold">Family (Khandaan)</h2><p className="text-sm text-muted">Is janwar ke bachay</p></div>
        {canEdit && <button ref={addButtonRef} type="button" onClick={() => { setDialogOpen(true); setError(""); }} disabled={busy}
          className="min-h-11 rounded-lg bg-[#1f6b46] px-4 text-sm font-semibold text-white hover:bg-[#195b3b] disabled:opacity-60">+ Add Family Relation</button>}
      </header>

      <article className="flex min-h-[240px] flex-col items-center justify-center gap-2 rounded-xl bg-[#1f3a2e] px-3 py-5 text-center text-white sm:py-6">
        <FamilyPhoto animal={animal} size="large" />
        <h3 className="text-2xl font-bold">{animal.tag}</h3>
        <div className="flex flex-wrap justify-center gap-2 text-xs font-semibold">
          {[animalGender(animal), animalFamilyCategory(animal), status, animalAge(animal, today), animal.breed || "Breed darj nahi"].map((label, index) =>
            <span key={`${index}-${label}`} className="rounded-full bg-[#2c5b48] px-3 py-1.5 text-white">{label}</span>)}
        </div>
      </article>

      <section className="mt-4" aria-labelledby="animal-family-children-title">
        <h3 id="animal-family-children-title" className="border-b border-line pb-2 text-base font-bold">Bachay (Children) · {childRelations.length}</h3>
        {childRelations.length ? <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
          {childRelations.map((entry) => <article key={entry.animal.id} className="flex min-w-0 items-center gap-3 rounded-xl border border-line bg-white p-3.5">
            <Link href={`/janwar/?id=${encodeURIComponent(entry.animal.id)}`} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1f6b46]">
              <FamilyPhoto animal={entry.animal} size="small" />
              <span className="min-w-0">
                <strong className="block truncate text-base text-ink">{entry.animal.tag}</strong>
                <span className="block text-sm text-muted">{animalDetails(entry.animal, today)}</span>
                <span className="block truncate text-sm text-muted">{entry.animal.breed || "Breed darj nahi"}</span>
                <span className="mt-1 inline-flex rounded-full bg-[#e4efe7] px-2.5 py-1 text-[11px] font-bold text-[#1f3a2e]">CHILD</span>
              </span>
            </Link>
            {canEdit && entry.removable && <button type="button" onClick={() => void remove(entry)} disabled={busy || removingId === entry.animal.id}
              className="min-h-11 shrink-0 rounded-lg border border-line px-3 text-sm font-semibold text-[#1f6b46] hover:bg-[#e4efe7] disabled:opacity-50"
              aria-label={`Remove family relation for ${entry.animal.tag}`}>{removingId === entry.animal.id ? "Removing…" : "Remove"}</button>}
          </article>)}
        </div> : <p className="mt-3 text-sm text-muted">No family relations recorded.</p>}
      </section>
      {error && !dialogOpen && <p role="alert" className="mt-3 text-sm font-medium text-udhaar">{error}</p>}
    </section>

    {dialogOpen && <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/80 p-3 sm:p-5">
      <form ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="add-family-relation-title" onSubmit={(event) => void save(event)}
        onKeyDown={(event: KeyboardEvent<HTMLFormElement>) => {
          if (event.key === "Escape" && !busy) { closeDialog(); return; }
          if (event.key !== "Tab") return;
          const controls = dialogRef.current?.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled), textarea:not(:disabled), [href], [tabindex]:not([tabindex='-1'])");
          if (!controls?.length) return;
          const first = controls[0];
          const last = controls[controls.length - 1];
          if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
          else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
        }}
        className="my-auto w-full max-w-[616px] rounded-2xl bg-white p-5 text-ink shadow-2xl sm:p-7">
        <h2 id="add-family-relation-title" className="text-xl font-bold">Add Family Relation</h2>
        <p className="mt-1 text-sm text-muted">Janwar {animal.tag} ka bachcha (Child) jodein</p>
        <label htmlFor="family-child-search" className="mt-3 block text-sm font-semibold">Bachcha chunein</label>
        <input id="family-child-search" type="search" autoFocus value={search} onChange={(event) => { setSearch(event.target.value); setSelectedId(""); }}
          placeholder="Tag number search karein" className="mt-1 min-h-11 w-full rounded-lg border border-[#1f6b46] px-3 outline-none focus:ring-2 focus:ring-[#1f6b46]/25" />
        <div className="mt-1 max-h-40 overflow-y-auto rounded-lg border border-line" role="listbox" aria-label="Farm ke janwar">
          {results.map((child) => <button type="button" key={child.id} role="option" aria-selected={selectedId === child.id} onClick={() => setSelectedId(child.id)}
            className={`flex min-h-11 w-full items-center justify-between gap-3 border-b border-line px-3 py-2 text-left last:border-0 hover:bg-ground ${selectedId === child.id ? "bg-[#e4efe7]" : "bg-white"}`}>
            <strong>{child.tag}</strong><span className="text-right text-xs text-muted">{animalDetails(child, today)}</span>
          </button>)}
          {!results.length && <p className="px-3 py-3 text-sm text-muted">Koi munasib janwar nahi mila.</p>}
        </div>
        <p className="mt-1 text-xs text-muted">Farm ke janwaron mein se chunein. {animal.tag} {animal.sex === "female" ? "mada hai, is liye woh in bachon ki Walida banegi." : "nar hai, is liye woh in bachon ka Walid banega."}</p>
        <label htmlFor="family-relation-note" className="mt-3 block text-sm font-semibold">Note (optional)</label>
        <textarea id="family-relation-note" maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} rows={2}
          className="mt-1 min-h-[54px] w-full rounded-lg border border-line px-3 py-2 text-sm" />
        {error && <p role="alert" className="mt-3 text-sm font-medium text-udhaar">{error}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={closeDialog} disabled={busy} className="min-h-11 rounded-lg border border-line px-4 font-semibold disabled:opacity-50">Cancel</button>
          <button type="submit" disabled={busy || !selected} className="min-h-11 rounded-lg bg-[#1f6b46] px-5 font-semibold text-white disabled:opacity-50">{busy ? "Saving…" : "Save"}</button>
        </div>
      </form>
    </div>}
  </>;
}
