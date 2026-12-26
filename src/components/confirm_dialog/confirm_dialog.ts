import { Component, HostListener, inject } from "@angular/core";
import { ConfirmService } from "@services/confirm";

@Component({
    selector: "app-confirm-dialog",
    template: `
        @if (confirm.active(); as dialog) {
            <div
                class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-(--space-view)"
                (click)="confirm.answer(false)">
                <div
                    role="alertdialog"
                    aria-modal="true"
                    [attr.aria-labelledby]="'confirm-dialog-title'"
                    [attr.aria-describedby]="'confirm-dialog-message'"
                    class="bg-background border-border flex w-full max-w-md flex-col gap-4 border p-(--space-view)"
                    (click)="$event.stopPropagation()">
                    <h2 id="confirm-dialog-title" class="text-headline">{{ dialog.title }}</h2>
                    <p id="confirm-dialog-message" class="text-normal text-foreground-variant">
                        {{ dialog.message }}
                    </p>
                    <div class="mt-2 flex items-center justify-end gap-2">
                        <button
                            type="button"
                            (click)="confirm.answer(false)"
                            class="button button-fill-muted">
                            <span>{{ dialog.cancelLabel }}</span>
                        </button>
                        <button
                            type="button"
                            (click)="confirm.answer(true)"
                            class="button"
                            [class.button-fill-destructive]="dialog.destructive"
                            [class.button-fill-primary]="!dialog.destructive">
                            <span>{{ dialog.confirmLabel }}</span>
                        </button>
                    </div>
                </div>
            </div>
        }
    `
})
export class ConfirmDialog {
    readonly confirm = inject(ConfirmService);

    @HostListener("document:keydown.escape")
    onEscape(): void {
        if (this.confirm.active()) {
            this.confirm.answer(false);
        }
    }
}
