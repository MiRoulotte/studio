import { Component } from "@angular/core";
import { EmptyState } from "@components/empty_state/empty_state";
import { PageHeader } from "@components/page_header/page_header";

@Component({
    selector: "section-gallery",
    imports: [PageHeader, EmptyState],
    template: `
        <app-page-header title="Galería" />
        <div class="adaptive-padding pb-(--space-view)">
            <app-empty-state
                icon="ibm-media-library"
                title="Galería multimedia"
                description="Este módulo se migrará en su propio PR conectado a /media." />
        </div>
    `
})
export class GallerySection {}
