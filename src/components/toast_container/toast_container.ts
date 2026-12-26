import { Component, inject } from "@angular/core";
import { ToastKind, ToastService } from "@services/toast";

const ICON_BY_KIND: Record<ToastKind, string> = {
    success: "ibm-checkmark-filled text-success",
    error: "ibm-warning-filled text-error",
    info: "ibm-information-filled text-accent"
};

const BORDER_BY_KIND: Record<ToastKind, string> = {
    success: "border-l-success",
    error: "border-l-error",
    info: "border-l-accent"
};

@Component({
    selector: "app-toast-container",
    template: `
        @if (toast.toasts().length > 0) {
            <div
                aria-live="polite"
                aria-atomic="false"
                class="pointer-events-none fixed right-(--space-view) bottom-(--space-view) z-50 flex w-full max-w-sm flex-col gap-2">
                @for (item of toast.toasts(); track item.id) {
                    <div
                        role="status"
                        class="bg-muted border-border pointer-events-auto flex items-start gap-3 border border-l-4 px-4 py-3"
                        [class]="borderClass(item.kind)">
                        <i class="icon mt-0.5 shrink-0" [class]="iconClass(item.kind)"></i>
                        <p class="text-caption text-foreground grow">{{ item.message }}</p>
                        <button
                            type="button"
                            (click)="toast.dismiss(item.id)"
                            aria-label="Cerrar notificación"
                            class="text-muted-foreground-variant hover:text-foreground shrink-0 cursor-pointer">
                            <i class="icon-alt ibm-close text-current"></i>
                        </button>
                    </div>
                }
            </div>
        }
    `
})
export class ToastContainer {
    readonly toast = inject(ToastService);

    iconClass(kind: ToastKind): string {
        return ICON_BY_KIND[kind];
    }

    borderClass(kind: ToastKind): string {
        return BORDER_BY_KIND[kind];
    }
}
