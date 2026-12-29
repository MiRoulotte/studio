import { DatePipe } from "@angular/common";
import { Component, input, output } from "@angular/core";
import { StatusBadge } from "@components/status_badge/status_badge";
import { ContentStatus } from "@models/api";

@Component({
    selector: "app-content-preview-row",
    imports: [DatePipe, StatusBadge],
    host: {
        class: "flex h-[168px] w-full flex-row gap-[calc(var(--space-view)/2)]"
    },
    template: `
        <div class="bg-muted flex min-w-0 grow flex-row gap-(--space-view) p-(--space-view)">
            <div class="bg-background aspect-square h-full shrink-0 overflow-hidden">
                @if (coverUrl(); as url) {
                    <img
                        [src]="url"
                        [alt]="title()"
                        loading="lazy"
                        class="h-full w-full object-cover" />
                } @else {
                    <div class="flex h-full w-full items-center justify-center">
                        <i class="icon ibm-image text-muted-foreground-variant text-3xl"></i>
                    </div>
                }
            </div>

            <div class="flex h-full min-w-0 grow flex-col items-start justify-start gap-2">
                <div class="flex w-full min-w-0 items-center gap-3">
                    <h2 class="text-headline truncate">
                        {{ name() }}
                        @if (showYearInTitle() && date()) {
                            {{ date() | date: "yyyy" }}
                        }
                    </h2>
                    @if (status(); as currentStatus) {
                        <app-status-badge [status]="currentStatus" class="shrink-0" />
                    }
                </div>

                @if (meta()) {
                    <span class="text-label text-muted-foreground-variant truncate">
                        {{ meta() }}
                    </span>
                }

                <p class="text-normal line-clamp-3 overflow-hidden text-justify">
                    {{ description() || "Sin descripción disponible" }}
                </p>
            </div>
        </div>

        <div class="flex h-full shrink-0 flex-col">
            @if (status() === "published" && publicUrl(); as url) {
                <a
                    [href]="url"
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Ver en el blog"
                    aria-label="Ver en el blog"
                    class="button button-fill-primary bg-gray-10 hover:bg-gray-10-hover text-gray-60 dark:bg-gray-90 dark:hover:bg-gray-90-hover dark:text-gray-40 max-h-none grow">
                    <i class="ibm-view"></i>
                </a>
            }
            <button
                type="button"
                (click)="edit.emit()"
                title="Editar"
                aria-label="Editar"
                class="button button-fill-accent bg-blue-10 hover:bg-blue-10-hover text-blue-60 dark:bg-blue-90 dark:hover:bg-blue-90-hover dark:text-blue-40 max-h-none grow">
                <i class="ibm-edit"></i>
            </button>
            <button
                type="button"
                (click)="delete.emit()"
                title="Eliminar"
                aria-label="Eliminar"
                class="button button-fill-destructive bg-red-10 hover:bg-red-10-hover text-red-60 dark:bg-red-90 dark:hover:bg-red-90-hover dark:text-red-40 max-h-none grow">
                <i class="ibm-trash-can"></i>
            </button>
        </div>
    `
})
export class ContentPreviewRow {
    readonly name = input.required<string>();
    readonly title = input.required<string>();
    readonly description = input<string | null>(null);
    readonly coverUrl = input<string | null>(null);
    readonly date = input<string | null>(null);
    readonly status = input<ContentStatus | undefined>(undefined);
    readonly publicUrl = input<string | null>(null);
    readonly showYearInTitle = input(true);
    readonly meta = input<string | null>(null);

    readonly edit = output<void>();
    readonly delete = output<void>();
}
