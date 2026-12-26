import { Component } from "@angular/core";
import { EmptyState } from "@components/empty_state/empty_state";
import { PageHeader } from "@components/page_header/page_header";

@Component({
    selector: "section-home",
    imports: [PageHeader, EmptyState],
    template: `
        <app-page-header title="Inicio" />
        <div class="adaptive-padding pb-(--space-view)">
            <app-empty-state
                icon="ibm-notebook"
                title="Panel de Mi Roulotte Studio"
                description="El resumen de viajes, etapas, comentarios pendientes y accesos rápidos se añade en el siguiente módulo." />
        </div>
    `
})
export class HomeSection {}
