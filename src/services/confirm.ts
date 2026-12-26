import { Injectable, signal } from "@angular/core";

export interface ConfirmOptions {
    title: string;
    message: string;
    confirmLabel?: string;
    cancelLabel?: string;
    destructive?: boolean;
}

export interface ActiveConfirmDialog extends Required<ConfirmOptions> {
    resolve: (result: boolean) => void;
}

@Injectable({
    providedIn: "root"
})
export class ConfirmService {
    private readonly dialogState = signal<ActiveConfirmDialog | null>(null);

    readonly active = this.dialogState.asReadonly();

    confirm(options: ConfirmOptions): Promise<boolean> {
        const previous = this.dialogState();

        if (previous) {
            previous.resolve(false);
        }

        return new Promise<boolean>((resolve) => {
            this.dialogState.set({
                title: options.title,
                message: options.message,
                confirmLabel: options.confirmLabel ?? "Confirmar",
                cancelLabel: options.cancelLabel ?? "Cancelar",
                destructive: options.destructive ?? false,
                resolve
            });
        });
    }

    answer(result: boolean): void {
        const current = this.dialogState();

        if (!current) return;

        this.dialogState.set(null);
        current.resolve(result);
    }
}
