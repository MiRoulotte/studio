import { Component } from "@angular/core";
import { EmptyState } from "@components/empty_state/empty_state";
import { PageHeader } from "@components/page_header/page_header";

@Component({
    selector: "section-comments",
    imports: [PageHeader, EmptyState],
    template: `
        <app-page-header title="Comentarios" />
        <div class="adaptive-padding pb-(--space-view)">
            <app-empty-state
                icon="ibm-chat"
                title="Moderación de comentarios"
                description="Este módulo se migrará en su propio PR conectado a /comments." />
        </div>
    `
})
export class CommentsSection {}
