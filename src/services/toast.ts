import { Injectable, signal } from "@angular/core";

export type ToastKind = "success" | "error" | "info";

export interface ToastMessage {
    id: number;
    kind: ToastKind;
    message: string;
}

const DEFAULT_DURATION_MS = 4500;

@Injectable({
    providedIn: "root"
})
export class ToastService {
    private nextId = 1;
    private readonly items = signal<ToastMessage[]>([]);
    private readonly timers = new Map<number, ReturnType<typeof setTimeout>>();

    readonly toasts = this.items.asReadonly();

    show(kind: ToastKind, message: string, durationMs = DEFAULT_DURATION_MS): void {
        const id = this.nextId++;

        this.items.update((list) => [...list, { id, kind, message }]);

        if (durationMs > 0) {
            const timer = setTimeout(() => this.dismiss(id), durationMs);

            this.timers.set(id, timer);
        }
    }

    success(message: string, durationMs = DEFAULT_DURATION_MS): void {
        this.show("success", message, durationMs);
    }

    error(message: string, durationMs = 6000): void {
        this.show("error", message, durationMs);
    }

    info(message: string, durationMs = DEFAULT_DURATION_MS): void {
        this.show("info", message, durationMs);
    }

    dismiss(id: number): void {
        const timer = this.timers.get(id);

        if (timer) {
            clearTimeout(timer);
            this.timers.delete(id);
        }

        this.items.update((list) => list.filter((item) => item.id !== id));
    }
}
