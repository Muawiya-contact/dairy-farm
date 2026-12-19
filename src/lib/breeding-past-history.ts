import { daysBetween } from "./dates";

export type PastInsemination = { date: string; semen: string; result: "pregnant" | "not_pregnant" };
export type PastCycleOutcome = "calved" | "aborted" | "pregnant_ongoing" | "not_pregnant";
export type PastBreedingCycle = {
  cycleNo: number; inseminations: PastInsemination[]; outcome: PastCycleOutcome;
  outcomeDate: string | null; femaleCalves: number; maleCalves: number; notes: string;
};
export type PastBreedingSummary = { totalInseminations: number; totalPregnancies: number; femaleCalves: number; maleCalves: number; calvings: number };

export function breedingStats(cycles: PastBreedingCycle[], summaries: PastBreedingSummary[] = []) {
  const detailed = cycles.reduce((result, cycle) => {
    result.totalInseminations += cycle.inseminations.length;
    result.totalPregnancies += cycle.inseminations.filter((item) => item.result === "pregnant").length;
    result.failAttempts += cycle.inseminations.filter((item) => item.result === "not_pregnant").length;
    result.femaleCalves += cycle.femaleCalves;
    result.maleCalves += cycle.maleCalves;
    if (cycle.outcome === "calved" && cycle.outcomeDate) result.calvings.push(cycle.outcomeDate);
    return result;
  }, { totalInseminations: 0, totalPregnancies: 0, failAttempts: 0, femaleCalves: 0, maleCalves: 0, calvings: [] as string[] });
  for (const summary of summaries) {
    detailed.totalInseminations += summary.totalInseminations;
    detailed.totalPregnancies += summary.totalPregnancies;
    detailed.failAttempts += Math.max(0, summary.totalInseminations - summary.totalPregnancies);
    detailed.femaleCalves += summary.femaleCalves;
    detailed.maleCalves += summary.maleCalves;
  }
  const calvings = detailed.calvings.sort();
  const calvingInterval = calvings.length > 1 ? daysBetween(calvings.at(-2)!, calvings.at(-1)!) : null;
  return {
    ...detailed,
    totalCalves: detailed.femaleCalves + detailed.maleCalves,
    conceptionRate: detailed.totalInseminations ? Math.round(detailed.totalPregnancies / detailed.totalInseminations * 100) : 0,
    inseminationsPerPregnancy: detailed.totalPregnancies ? detailed.totalInseminations / detailed.totalPregnancies : null,
    calvingInterval: calvingInterval !== null && calvingInterval >= 0 ? calvingInterval : null,
    calvingCount: detailed.calvings.length + summaries.reduce((sum, item) => sum + item.calvings, 0),
  };
}

export function validatePastCycles(cycles: PastBreedingCycle[], today: string) {
  let previousOutcome = "";
  const errors: string[] = [];
  for (const [index, cycle] of cycles.entries()) {
    const label = `Cycle ${index + 1}`;
    if (!cycle.inseminations.length && cycle.outcome !== "not_pregnant") errors.push(`${label}: add an insemination.`);
    let previousDate = "";
    const successes = cycle.inseminations.filter((item) => item.result === "pregnant");
    if (successes.length > 1 || (successes.length === 1 && cycle.inseminations.at(-1)?.result !== "pregnant")) errors.push(`${label}: only the final insemination can be marked pregnant.`);
    for (const item of cycle.inseminations) {
      if (!item.date || item.date > today || (previousDate && item.date <= previousDate)) errors.push(`${label}: insemination dates must be valid, chronological, and not future dates.`);
      if (!item.semen.trim()) errors.push(`${label}: enter semen / bull for every insemination.`);
      previousDate = item.date;
    }
    if (previousOutcome && cycle.inseminations[0]?.date <= previousOutcome) errors.push(`${label}: the next cycle must start after the prior outcome.`);
    if (["calved", "aborted", "pregnant_ongoing"].includes(cycle.outcome) && !successes.length) errors.push(`${label}: mark the successful insemination as pregnant.`);
    if (["calved", "aborted"].includes(cycle.outcome)) {
      if (!cycle.outcomeDate || cycle.outcomeDate > today || !successes.length || cycle.outcomeDate <= successes[0].date) errors.push(`${label}: outcome date must follow the successful insemination and cannot be in the future.`);
    }
    if (cycle.outcome === "calved" && cycle.femaleCalves + cycle.maleCalves < 1) errors.push(`${label}: at least one calf is required.`);
    if (cycle.outcome === "not_pregnant" && successes.length) errors.push(`${label}: a failed cycle cannot contain a pregnant result.`);
    if (cycle.outcome === "pregnant_ongoing" && index < cycles.length - 1) errors.push(`${label}: an ongoing pregnancy must be the latest cycle.`);
    previousOutcome = cycle.outcomeDate ?? cycle.inseminations.at(-1)?.date ?? "";
  }
  return [...new Set(errors)];
}
