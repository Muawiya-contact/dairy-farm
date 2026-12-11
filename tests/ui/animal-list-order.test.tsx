import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { fixtures, farmMocks, makeFarmData, renderWithQuery, supabaseMocks } from "./utils";
import FarmAnimals from "@/components/FarmAnimals";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));

it("orders numeric tags before text tags and uses category when name is missing", () => {
  const cow = fixtures.cow;
  farmMocks.useFarmData.mockReturnValue({ data: makeFarmData({ animals: [
    { ...cow, id: "a3", tag: "1151", name: null, breed: "Holstein" },
    { ...cow, id: "a4", tag: "QA-7", name: null, category: "calf", breed: "Holstein" },
    { ...cow, id: "a1", tag: "81", name: "Moti", breed: "Holstein" },
    { ...cow, id: "a2", tag: "180", name: null, breed: "Holstein" },
  ] }), error: null });
  renderWithQuery(<FarmAnimals />);
  const links = screen.getAllByRole("link").filter((element) => element.getAttribute("href")?.startsWith("/janwar?id="));
  expect(links.map((element) => element.getAttribute("href"))).toEqual([
    "/janwar?id=a1", "/janwar?id=a2", "/janwar?id=a3", "/janwar?id=a4",
  ]);
  expect(links[0]).toHaveTextContent("Moti");
  expect(links[1]).toHaveTextContent("Gaye");
  expect(links[3]).toHaveTextContent("Bacha");
  expect(links[2].textContent?.match(/Holstein/g)).toHaveLength(1);
});

it("marks an animal with an active milk hold in the list", async () => {
  farmMocks.useFarmData.mockReturnValue({ data: makeFarmData(), error: null });
  farmMocks.loadMilkWithdrawalOverview.mockResolvedValueOnce([
    { animal_id: fixtures.cow.id, tag: fixtures.cow.tag, name: fixtures.cow.name, withdrawal_until: fixtures.today },
  ]);
  renderWithQuery(<FarmAnimals />);

  const badge = await screen.findByText(/Doodh hold · .* tak/);
  expect(badge.closest("a")).toHaveAttribute("href", "/janwar?id=animal-1");
});

it("shows ten animals per page and resets pagination when searching", async () => {
  const user = userEvent.setup();
  farmMocks.useFarmData.mockReturnValue({ data: makeFarmData({ animals: Array.from({ length: 21 }, (_, index) => ({
    ...fixtures.cow, id: `animal-${index + 1}`, tag: String(101 + index), name: `Animal ${index + 1}`,
  })) }), error: null });
  renderWithQuery(<FarmAnimals />);

  const animalLinks = () => screen.getAllByRole("link").filter((element) => element.getAttribute("href")?.startsWith("/janwar?id="));
  expect(animalLinks()).toHaveLength(10);
  expect(screen.getByText("Janwar 1–10 / 21 · Safha 1 / 3")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Pichhla safha" })).toBeDisabled();

  await user.click(screen.getByRole("button", { name: "Agla safha" }));
  expect(animalLinks()).toHaveLength(10);
  expect(animalLinks()[0]).toHaveTextContent("Animal 11");
  await user.click(screen.getByRole("button", { name: "Agla safha" }));
  expect(animalLinks()).toHaveLength(1);
  expect(animalLinks()[0]).toHaveTextContent("Animal 21");
  expect(screen.getByRole("button", { name: "Agla safha" })).toBeDisabled();

  await user.type(screen.getByPlaceholderText("Tag ya nasal"), "Animal 1");
  expect(animalLinks()).toHaveLength(10);
  expect(screen.getByText("Janwar 1–10 / 11 · Safha 1 / 2")).toBeInTheDocument();
});

it("shows a newly added animal on its page", async () => {
  const user = userEvent.setup();
  let data = makeFarmData({ animals: Array.from({ length: 20 }, (_, index) => ({
    ...fixtures.cow, id: `animal-${index + 1}`, tag: String(101 + index), name: `Animal ${index + 1}`,
  })) });
  farmMocks.useFarmData.mockImplementation(() => ({ data, error: null }));
  supabaseMocks.getSupabase.mockImplementation(() => ({
    from: () => ({
      insert: async (value: { tag: string }) => {
        data = { ...data, animals: [...data.animals, { ...fixtures.cow, id: "animal-created", tag: value.tag, name: "New animal" }] };
        return { error: null };
      },
    }),
  }) as never);
  renderWithQuery(<FarmAnimals />);

  await user.click(screen.getByRole("button", { name: "Naya" }));
  await user.type(screen.getByRole("textbox", { name: "Tag number" }), "Z-CREATED");
  await user.type(screen.getByLabelText("Farm mein aane ki tareekh"), fixtures.today);
  await user.click(screen.getByRole("button", { name: "Janwar save karein" }));

  await waitFor(() => expect(screen.getByRole("link", { name: /Z-CREATED/ })).toBeInTheDocument());
  expect(screen.getByText("Janwar 21–21 / 21 · Safha 3 / 3")).toBeInTheDocument();
});
