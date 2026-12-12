"use client";

import { Component, type ReactNode } from "react";
import { friendlyError } from "@/lib/errors";
import { WarningIcon } from "@/components/icons";

type Props = { section: string; children: ReactNode };
type State = { error: Error | null };

export class SettingsSectionBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State { return { error }; }

  componentDidCatch() { /* Section failures are shown locally for retry. */ }

  render() {
    if (!this.state.error) return this.props.children;
    return <div role="alert" className="flex min-w-0 items-start gap-3 rounded-2xl border border-udhaar bg-udhaar-soft p-4 text-udhaar">
      <WarningIcon className="mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1"><p className="font-bold">{this.props.section} nahi khula</p><p className="text-sm">{friendlyError(this.state.error)}</p><button type="button" onClick={() => this.setState({ error: null })} className="mt-2 min-h-11 rounded-xl border border-udhaar bg-paper px-3 font-semibold">Dobara koshish</button></div>
    </div>;
  }
}
