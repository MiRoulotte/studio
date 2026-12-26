import { Component, input, output } from "@angular/core";

@Component({
    selector: "app-pagination",
    template: `
        @if (totalPages() > 1) {
            <nav
                aria-label="Paginación"
                class="flex w-full items-center justify-between gap-4 pt-4">
                <span class="text-label text-muted-foreground-variant lining-nums tabular-nums">
                    Página {{ page() }} de {{ totalPages() }} · {{ total() }} elementos
                </span>
                <div class="flex items-center gap-1">
                    <button
                        type="button"
                        [disabled]="page() <= 1"
                        (click)="pageChange.emit(page() - 1)"
                        aria-label="Página anterior"
                        class="button button-fill-muted">
                        <i class="ibm-chevron-left"></i>
                    </button>
                    <button
                        type="button"
                        [disabled]="page() >= totalPages()"
                        (click)="pageChange.emit(page() + 1)"
                        aria-label="Página siguiente"
                        class="button button-fill-muted">
                        <i class="ibm-chevron-right"></i>
                    </button>
                </div>
            </nav>
        }
    `
})
export class Pagination {
    readonly page = input.required<number>();
    readonly totalPages = input.required<number>();
    readonly total = input.required<number>();
    readonly pageChange = output<number>();
}
