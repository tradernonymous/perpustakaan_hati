// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { TipsFlipbook } from "@/components/TipsFlipbook";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderReader() {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  const { container } = render(<TipsFlipbook artwork />);
  return {
    viewer: screen.getByRole("region", { name: "Buku selak Tips Psikologi Suami Isteri" }),
    container,
  };
}

it("renders font-size controls with three buttons", () => {
  const { viewer } = renderReader();
  const group = within(viewer).getByRole("group", { name: "Saiz teks" });
  const buttons = within(group).getAllByRole("button");
  expect(buttons).toHaveLength(3);
  expect(buttons[0].textContent).toBe("A−");
  expect(buttons[1].textContent).toBe("A");
  expect(buttons[2].textContent).toBe("A+");
});

it("defaults to base font size", () => {
  const { viewer } = renderReader();
  expect(viewer.getAttribute("data-font")).toBe("base");
});

it("changes data-font attribute when a size button is clicked", () => {
  const { viewer } = renderReader();
  const largeBtn = within(viewer).getByRole("button", { name: "Saiz teks A+" });
  fireEvent.click(largeBtn);
  expect(viewer.getAttribute("data-font")).toBe("large");

  const smallBtn = within(viewer).getByRole("button", { name: "Saiz teks A−" });
  fireEvent.click(smallBtn);
  expect(viewer.getAttribute("data-font")).toBe("small");
});

it("marks the active font-size button with aria-pressed", () => {
  const { viewer } = renderReader();
  const baseBtn = within(viewer).getByRole("button", { name: "Saiz teks A" });
  expect(baseBtn.getAttribute("aria-pressed")).toBe("true");

  const largeBtn = within(viewer).getByRole("button", { name: "Saiz teks A+" });
  fireEvent.click(largeBtn);
  expect(largeBtn.getAttribute("aria-pressed")).toBe("true");
  expect(baseBtn.getAttribute("aria-pressed")).toBe("false");
});
