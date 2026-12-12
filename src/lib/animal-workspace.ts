import { getSupabase } from "./supabase";

export const animalStatuses = ["breeder", "pregnant", "dry", "milking", "pre_milk", "calf", "other"] as const;
export type HerdStatus = typeof animalStatuses[number];
export const species = ["cow", "buffalo"] as const;
export const sexes = ["male", "female"] as const;
export const pageSize = 12;

export type HerdFilters = { min: string; max: string; status: string; species: string; sexes: string[] };
export const emptyHerdFilters: HerdFilters = { min: "", max: "", status: "", species: "", sexes: [] };

type Measurement = { id: string; weight_date: string; weight_kg: number; created_at: string };
export type HerdAnimal = {
  id: string; tag: string; name: string | null; species: typeof species[number];
  sex: typeof sexes[number]; status: HerdStatus; age_months: number | null;
  photo_path: string | null; photo_thumb_path: string | null; weight: number | null; change: number | null; history: Measurement[] | null;
};
type HerdPage = {
  rows: HerdAnimal[]; total: number; herdSize: number; average: number | null;
  gained: number; lost: number; types: Record<string, number>; statuses: Record<string, number>;
};

export async function loadHerdPage(search: string, sort: string, tab: string, filters: HerdFilters, page: number, weights: boolean, includePhotos = true) {
  const { data, error } = await getSupabase().rpc("animal_workspace", {
    p_search: search.trim(), p_sort: sort, p_tab: tab, p_status: filters.status,
    p_species: filters.species, p_sexes: filters.sexes,
    p_min_age: filters.min === "" ? null : Number(filters.min),
    p_max_age: filters.max === "" ? null : Number(filters.max), p_page: page, p_weights: weights,
  });
  if (error) throw error;
  const result = data as unknown as HerdPage;
  const paths = result.rows.flatMap(({ photo_path, photo_thumb_path }) => photo_path ? [photo_thumb_path ?? photo_path] : []);
  const photoUrls = new Map<string, string>();
  if (paths.length && includePhotos && !weights) {
    const signed = await getSupabase().storage.from("animal-photos").createSignedUrls(paths, 3600);
    for (const item of signed.data ?? []) {
      if (item.path && item.signedUrl) photoUrls.set(item.path, item.signedUrl);
    }
  }
  return { ...result, photoUrls };
}

export function loadHerdPickerPage(search: string) {
  return loadHerdPage(search, "tag", "", emptyHerdFilters, 1, false, false);
}

export async function createHerdAnimal(form: FormData) {
  const read = (name: string) => String(form.get(name) ?? "").trim();
  const { data, error } = await getSupabase().rpc("create_herd_animal", {
    p_tag: read("tag"), p_sex: read("sex"), p_species: read("species"), p_status: read("status"),
    p_birth: read("birth") || null, p_weight: read("weight") ? Number(read("weight")) : null,
  });
  if (error) throw error;
  return data;
}
