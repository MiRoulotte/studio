import { Component, input } from "@angular/core";
import { isSafeLinkUrl, isSafeMediaUrl, type TiptapMark, type TiptapNode } from "./extensions";

@Component({
    selector: "app-content-preview",
    template: `
        @for (node of nodes(); track $index) {
            @switch (node.type) {
                @case ("doc") {
                    <app-content-preview [nodes]="node.content ?? []" />
                }
                @case ("heading") {
                    <h3 class="text-headline my-3 text-left" [class]="alignClass(node.attrs)">
                        <app-content-preview [nodes]="node.content ?? []" />
                    </h3>
                }
                @case ("paragraph") {
                    <p class="text-normal my-1 text-justify" [class]="alignClass(node.attrs)">
                        <app-content-preview [nodes]="node.content ?? []" />
                    </p>
                }
                @case ("bulletList") {
                    <ul class="my-1 list-disc" [class]="alignClass(node.attrs)">
                        <app-content-preview [nodes]="node.content ?? []" />
                    </ul>
                }
                @case ("orderedList") {
                    <ol class="my-1 list-decimal" [class]="alignClass(node.attrs)">
                        <app-content-preview [nodes]="node.content ?? []" />
                    </ol>
                }
                @case ("listItem") {
                    <li class="text-normal ml-8 text-left">
                        <app-content-preview [nodes]="unwrapListItem(node.content ?? [])" />
                    </li>
                }
                @case ("blockquote") {
                    <blockquote class="border-border my-2 border-l-2 pl-4 italic">
                        <app-content-preview [nodes]="node.content ?? []" />
                    </blockquote>
                }
                @case ("hardBreak") {
                    <br />
                }
                @case ("horizontalRule") {
                    <hr class="border-border my-2 w-full" />
                }
                @case ("image") {
                    @if (safeMediaUrl(node.attrs?.["src"]); as src) {
                        <figure
                            class="bg-muted my-2 overflow-hidden"
                            [class]="mediaClasses(node.attrs)">
                            <img
                                [src]="src"
                                [alt]="stringAttr(node.attrs?.['caption'] ?? node.attrs?.['alt'])"
                                class="h-full w-full object-cover" />
                            @if (stringAttr(node.attrs?.["caption"]); as caption) {
                                <figcaption
                                    class="text-label text-muted-foreground-variant px-3 py-2 text-center">
                                    {{ caption }}
                                </figcaption>
                            }
                        </figure>
                    }
                }
                @case ("video") {
                    @if (safeMediaUrl(node.attrs?.["src"] ?? node.attrs?.["url"]); as src) {
                        <div
                            class="bg-muted relative my-2 flex aspect-video items-center justify-center overflow-hidden"
                            [class]="mediaClasses(node.attrs)">
                            @if (safeMediaUrl(node.attrs?.["thumbnail"]); as thumb) {
                                <img
                                    [src]="thumb"
                                    [alt]="stringAttr(node.attrs?.['title']) || 'Vídeo'"
                                    class="h-full w-full object-cover opacity-70" />
                            }
                            <div
                                class="bg-muted text-foreground absolute flex max-w-[90%] flex-col items-center gap-2 px-5 py-3 text-center">
                                <i class="icon ibm-video"></i>
                                <span class="text-caption truncate">
                                    {{ stringAttr(node.attrs?.["title"]) || src }}
                                </span>
                            </div>
                        </div>
                    }
                }
                @case ("mosaic") {
                    <div
                        class="editor-mosaic my-2"
                        [style.--mosaic-cols]="mosaicCols(node.attrs?.['template'])">
                        <app-content-preview [nodes]="node.content ?? []" />
                    </div>
                }
                @case ("text") {
                    @if (node.text) {
                        @if (safeLinkMark(node.marks); as link) {
                            <a
                                [href]="link.href"
                                [attr.target]="link.target"
                                [attr.rel]="link.target === '_blank' ? 'noopener noreferrer' : null"
                                class="link"
                                [class]="textClasses(node.marks)">
                                {{ node.text }}
                            </a>
                        } @else if (textClasses(node.marks); as cls) {
                            @if (cls) {
                                <span [class]="cls">{{ node.text }}</span>
                            } @else {
                                {{ node.text }}
                            }
                        }
                    }
                }
            }
        }
    `
})
export class ContentPreview {
    readonly nodes = input.required<TiptapNode[]>();

    stringAttr(value: unknown): string {
        return typeof value === "string" ? value : "";
    }

    safeMediaUrl(value: unknown): string | null {
        return isSafeMediaUrl(value) ? value.trim() : null;
    }

    mosaicCols(value: unknown): number {
        if (typeof value === "number" && value >= 1 && value <= 24) {
            return value;
        }

        return 2;
    }

    alignClass(attrs?: Record<string, unknown>): string {
        const align = attrs?.["textAlign"];

        return typeof align === "string" && align ? `align-${align}` : "";
    }

    mediaClasses(attrs?: Record<string, unknown>): string {
        if (!attrs) return "";

        const classes: string[] = [];
        const aspectRatio = attrs["aspectRatio"];
        const cols = attrs["cols"];
        const rows = attrs["rows"];

        if (typeof aspectRatio === "string" && aspectRatio) {
            classes.push(`aspect-ratio-${aspectRatio}`);
        }
        if (typeof cols === "number" || typeof cols === "string") {
            classes.push(`col-${cols}`);
        }
        if (typeof rows === "number" || typeof rows === "string") {
            classes.push(`row-${rows}`);
        }

        return classes.join(" ");
    }

    unwrapListItem(children: TiptapNode[]): TiptapNode[] {
        return children.flatMap((child) =>
            child.type === "paragraph" && child.content ? child.content : [child]
        );
    }

    textClasses(marks: TiptapMark[] = []): string {
        const classes: string[] = [];

        for (const mark of marks) {
            switch (mark.type) {
                case "bold":
                    classes.push("bold");
                    break;
                case "italic":
                    classes.push("italic");
                    break;
                case "underline":
                    classes.push("underline");
                    break;
                case "strike":
                    classes.push("strikethrough");
                    break;
                case "textStyle": {
                    const color = mark.attrs?.["color"];

                    if (typeof color === "string" && color) {
                        classes.push(`color-${color}`);
                    }
                    break;
                }
            }
        }

        return classes.join(" ");
    }

    safeLinkMark(marks: TiptapMark[] = []): { href: string; target: string } | null {
        const link = marks.find((mark) => mark.type === "link");
        const href = link?.attrs?.["href"];

        if (!isSafeLinkUrl(href)) return null;

        return {
            href: href.trim(),
            target: link?.attrs?.["target"] === "_blank" ? "_blank" : "_self"
        };
    }
}
