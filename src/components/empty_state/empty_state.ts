import { Component, input } from "@angular/core";

@Component({
    selector: "app-empty-state",
    template: `
        <div
            class="bg-muted border-border flex w-full flex-col items-center justify-center gap-3 border px-6 py-12 text-center">
            @if (icon()) {
                <i class="icon text-muted-foreground-variant text-3xl" [class]="icon()"></i>
            }
            <h3 class="text-headline">{{ title() }}</h3>
            @if (description()) {
                <p class="text-normal text-muted-foreground-variant max-w-md">
                    {{ description() }}
                </p>
            }
            <div class="mt-2">
                <ng-content />
            </div>
        </div>
    `
})
export class EmptyState {
    readonly icon = input<string>("ibm-information");
    readonly title = input.required<string>();
    readonly description = input<string>("");
}
