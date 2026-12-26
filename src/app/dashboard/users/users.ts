import { Component } from "@angular/core";
import { EmptyState } from "@components/empty_state/empty_state";
import { PageHeader } from "@components/page_header/page_header";

@Component({
    selector: "section-users",
    imports: [PageHeader, EmptyState],
    template: `
        <app-page-header title="Usuarios" />
        <div class="adaptive-padding pb-(--space-view)">
            <app-empty-state
                icon="ibm-user-multiple"
                title="Gestión de usuarios"
                description="Este módulo se migrará en su propio PR conectado a /users (solo admin)." />
        </div>
    `
})
export class UsersSection {}
