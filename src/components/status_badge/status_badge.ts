import { Component, computed, input } from "@angular/core";
import { CommentStatus, ContentStatus, UserRole } from "@models/api";

export type BadgeStatus = ContentStatus | CommentStatus | UserRole | "active" | "inactive";

interface BadgeMeta {
    label: string;
    classes: string;
}

const BADGE_META: Record<BadgeStatus, BadgeMeta> = {
    draft: {
        label: "Borrador",
        classes: "bg-gray-20 text-gray-80 dark:bg-gray-80 dark:text-gray-20"
    },
    published: {
        label: "Publicado",
        classes: "bg-green-10 text-green-70 dark:bg-green-90 dark:text-green-30"
    },
    archived: {
        label: "Archivado",
        classes: "bg-yellow-10 text-yellow-70 dark:bg-yellow-90 dark:text-yellow-30"
    },
    pending: {
        label: "Pendiente",
        classes: "bg-yellow-10 text-yellow-70 dark:bg-yellow-90 dark:text-yellow-30"
    },
    approved: {
        label: "Aprobado",
        classes: "bg-green-10 text-green-70 dark:bg-green-90 dark:text-green-30"
    },
    spam: {
        label: "Spam",
        classes: "bg-red-10 text-red-70 dark:bg-red-90 dark:text-red-30"
    },
    hidden: {
        label: "Oculto",
        classes: "bg-gray-20 text-gray-70 dark:bg-gray-80 dark:text-gray-30"
    },
    admin: {
        label: "Admin",
        classes: "bg-blue-10 text-blue-70 dark:bg-blue-90 dark:text-blue-30"
    },
    editor: {
        label: "Editor",
        classes: "bg-teal-10 text-teal-70 dark:bg-teal-90 dark:text-teal-30"
    },
    reader: {
        label: "Lector",
        classes: "bg-gray-20 text-gray-70 dark:bg-gray-80 dark:text-gray-30"
    },
    active: {
        label: "Activo",
        classes: "bg-green-10 text-green-70 dark:bg-green-90 dark:text-green-30"
    },
    inactive: {
        label: "Inactivo",
        classes: "bg-red-10 text-red-70 dark:bg-red-90 dark:text-red-30"
    }
};

@Component({
    selector: "app-status-badge",
    template: `
        <span
            class="text-label inline-flex items-center px-2 py-1 font-medium whitespace-nowrap"
            [class]="meta().classes">
            {{ customLabel() || meta().label }}
        </span>
    `
})
export class StatusBadge {
    readonly status = input.required<BadgeStatus>();
    readonly customLabel = input<string | null>(null);

    readonly meta = computed(() => BADGE_META[this.status()]);
}
