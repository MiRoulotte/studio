import { Component } from "@angular/core";
import { EmptyState } from "@components/empty_state/empty_state";
import { PageHeader } from "@components/page_header/page_header";

@Component({
    selector: "section-settings",
    imports: [PageHeader, EmptyState],
    template: `
        <app-page-header title="Ajustes" />
        <div class="adaptive-padding pb-(--space-view)">
            <app-empty-state
                icon="ibm-settings"
                title="Ajustes de cuenta"
                description="Este módulo se migrará en su propio PR conectado a /auth/profile." />
        </div>
    `
})
export class SettingsSection {}
