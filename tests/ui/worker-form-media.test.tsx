import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { WorkerFormDrawer } from "@/components/WorkerFormDrawer";
import { renderWithQuery } from "./utils";

it("lets an owner cancel a selected worker photo before saving", async () => {
  const user = userEvent.setup();
  const { container } = renderWithQuery(
    <WorkerFormDrawer
      worker={null}
      owner={false}
      today="2026-12-13"
      busy={false}
      onCancel={vi.fn()}
      onSave={vi.fn()}
    />,
  );
  const picker = container.querySelector(
    'input[type="file"]',
  ) as HTMLInputElement;
  await user.upload(
    picker,
    new File(["photo"], "worker.png", { type: "image/png" }),
  );
  expect(screen.getByText("worker.png")).toBeInTheDocument();
  await user.click(
    screen.getByRole("button", { name: "Selected worker photo hata dein" }),
  );
  expect(screen.queryByText("worker.png")).not.toBeInTheDocument();
  expect(picker.files).toHaveLength(0);
});
