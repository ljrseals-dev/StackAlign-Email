import type { Email, EmailChangesPage } from "../../../packages/domain/src/models";

export interface Mutation { type: "created" | "updated" | "destroyed"; id: string; email?: Email; state: number }
export class IncrementalEmailLog {
  private mutations: Mutation[] = [];
  private state = 0;
  private generation = 0;
  constructor(private readonly maxChangesPerPage = 0) {
    if (!Number.isInteger(maxChangesPerPage) || maxChangesPerPage < 0) throw new RangeError("maxChangesPerPage must be a non-negative integer");
  }
  append(mutation: Omit<Mutation, "state">): string {
    this.state += 1;
    this.mutations.push({ ...mutation, state: this.state });
    return this.currentState;
  }
  private stateToken(sequence: number): string { return `g${this.generation}:s${sequence}`; }
  get currentState(): string { return this.stateToken(this.state); }
  reset(): string { this.mutations = []; this.state = 0; this.generation += 1; return this.currentState; }
  since(state: string): EmailChangesPage {
    const parsed = /^g(\d+):s(\d+)$/.exec(state);
    if (!parsed || Number(parsed[1]) !== this.generation || Number(parsed[2]) > this.state) throw new Error("cannotCalculateChanges");
    const start = Number(parsed[2]);
    const all = this.mutations.filter((m) => m.state > start);
    const page = this.maxChangesPerPage > 0 ? all.slice(0, this.maxChangesPerPage) : all;
    const pageState = page.length ? this.stateToken(page[page.length - 1]!.state) : this.currentState;
    const hasMoreChanges = page.length < all.length;
    return {
      oldState: state,
      newState: hasMoreChanges ? pageState : this.currentState,
      hasMoreChanges,
      created: page.filter((m) => m.type === "created").map((m) => m.id),
      updated: page.filter((m) => m.type === "updated").map((m) => m.id),
      destroyed: page.filter((m) => m.type === "destroyed").map((m) => m.id)
    };
  }
  changesSince(state: string): Mutation[] {
    const parsed = /^g(\d+):s(\d+)$/.exec(state);
    if (!parsed || Number(parsed[1]) !== this.generation) throw new Error("cannotCalculateChanges");
    const n = Number(parsed[2]);
    return this.mutations.filter((m) => m.state > n);
  }
}
