import { MediaType } from "@models/api";

export const formatFileSize = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
};

const MEDIA_TYPE_LABELS: Record<MediaType, string> = {
    image: "Imagen",
    video: "Vídeo",
    audio: "Audio",
    document: "Documento"
};

const MEDIA_TYPE_ICONS: Record<MediaType, string> = {
    image: "ibm-image",
    video: "ibm-video",
    audio: "ibm-music",
    document: "ibm-document"
};

export const mediaTypeLabel = (type: MediaType): string => MEDIA_TYPE_LABELS[type];

export const mediaTypeIcon = (type: MediaType): string => MEDIA_TYPE_ICONS[type];
