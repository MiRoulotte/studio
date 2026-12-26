import { Component, input } from "@angular/core";
import { RouterLink } from "@angular/router";

@Component({
    selector: "app-page-header",
    imports: [RouterLink],
    template: `
        <header
            class="section-header adaptive-padding bg-background flex h-(--space-y) w-full shrink-0 items-center">
            @if (backLink(); as target) {
                <a
                    [routerLink]="target"
                    aria-label="Volver"
                    class="back button button-fill-muted mr-[calc(var(--space)*4)]">
                    <i class="ibm-chevron-left"></i>
                </a>
            }
            <div class="mr-[calc(var(--space)*4)] flex min-w-0 flex-col">
                <h1 class="title text-subtitle truncate font-sans font-bold">
                    {{ title() }}
                </h1>
                @if (subtitle()) {
                    <span class="text-label text-muted-foreground-variant truncate">
                        {{ subtitle() }}
                    </span>
                }
            </div>
            <nav class="menu ml-auto flex shrink-0 flex-row items-center justify-end gap-1">
                <ng-content />
            </nav>
        </header>
    `
})
export class PageHeader {
    readonly title = input.required<string>();
    readonly subtitle = input<string | null>(null);
    readonly backLink = input<string | any[] | null>(null);
}
