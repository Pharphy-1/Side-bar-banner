import { definePluginSettings } from "@api/Settings";
import { ModalCloseButton, ModalContent, ModalFooter, ModalHeader, ModalRoot, openModal } from "@utils/modal";
import definePlugin, { OptionType } from "@utils/types";
import { Button, Forms, React, Text } from "@webpack/common";

interface CropData {
    // Percentages (0 to 100) representing the 2:1 window over the original image/GIF
    x: number;
    y: number;
    width: number;
    height: number;
}

const DEFAULT_CROP: CropData = { x: 0, y: 0, width: 100, height: 100 };

function isValidMediaUrl(url: string): boolean {
    const trimmed = url.trim();
    return /^https?:\/\/.+/i.test(trimmed) || /^data:image\/.+/i.test(trimmed);
}

const settings = definePluginSettings({
    mediaUrl: {
        type: OptionType.STRING,
        description: "Paste a direct link to a GIF or picture (.gif, .png, .jpg, .webp) to open the 2:1 crop window",
        default: "",
        onChange: (newUrl: string) => {
            if (newUrl && isValidMediaUrl(newUrl)) {
                openCropModal(newUrl.trim());
            }
            updateBannerStyle();
        },
    },
    recropButton: {
        type: OptionType.COMPONENT,
        description: "Adjust the 2:1 framing of your current GIF or picture",
        component: () => {
            const { mediaUrl } = settings.use(["mediaUrl"]);
            const valid = Boolean(mediaUrl && isValidMediaUrl(mediaUrl));

            return (
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px" }}>
                    <Text variant="text-sm/normal" color="text-muted">
                        {valid ? "Re-open the 2:1 crop window for your current media." : "Paste a valid GIF or picture URL above first."}
                    </Text>
                    <Button
                        size={Button.Sizes.SMALL}
                        color={Button.Colors.BRAND}
                        disabled={!valid}
                        onClick={() => openCropModal(mediaUrl.trim())}
                    >
                        Re-crop Current Media
                    </Button>
                </div>
            );
        },
    },
    cropJson: {
        type: OptionType.STRING,
        description: "Saved 2:1 crop coordinates (auto-updated by the crop window)",
        default: JSON.stringify(DEFAULT_CROP),
        onChange: updateBannerStyle,
    },
});

const STYLE_ID = "vencord-sidebar-media-banner";

function getCropData(): CropData {
    try {
        return JSON.parse(settings.store.cropJson || "") as CropData;
    } catch {
        return DEFAULT_CROP;
    }
}

function getCss() {
    const { mediaUrl } = settings.store;
    if (!mediaUrl || !isValidMediaUrl(mediaUrl)) return "";

    const crop = getCropData();
    // Convert crop box percentages into CSS background-size & background-position
    const bgWidthPct = (100 / crop.width) * 100;
    const bgHeightPct = (100 / crop.height) * 100;
    const posX = crop.width < 100 ? (crop.x / (100 - crop.width)) * 100 : 50;
    const posY = crop.height < 100 ? (crop.y / (100 - crop.height)) * 100 : 50;

    return `
        [data-list-id^="private-channels"] > div:first-child::before {
            content: "";
            display: block;
            width: calc(100% - 16px);
            aspect-ratio: 2 / 1;
            margin: 8px auto 6px auto;
            border-radius: 8px;
            background-image: url("${mediaUrl.trim()}");
            background-size: ${bgWidthPct}% ${bgHeightPct}%;
            background-position: ${posX}% ${posY}%;
            background-repeat: no-repeat;
            pointer-events: none;
        }
    `;
}

function updateBannerStyle() {
    let styleEl = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
    if (!styleEl) {
        styleEl = document.createElement("style");
        styleEl.id = STYLE_ID;
        document.head.appendChild(styleEl);
    }
    styleEl.textContent = getCss();
}

function CropModal({ mediaUrl, modalProps }: { mediaUrl: string; modalProps: any }) {
    const [naturalSize, setNaturalSize] = React.useState<{ w: number; h: number } | null>(null);
    const [box, setBox] = React.useState<CropData>(DEFAULT_CROP);
    const [dragging, setDragging] = React.useState<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
    const containerRef = React.useRef<HTMLDivElement>(null);

    // Initialize the largest possible centered 2:1 box once the GIF or picture loads
    const handleImageLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
        const img = e.currentTarget;
        const w = img.naturalWidth || 400;
        const h = img.naturalHeight || 200;
        setNaturalSize({ w, h });

        const imgAspect = w / h;
        const targetAspect = 2; // 2:1 ratio

        let cropW = 100;
        let cropH = 100;

        if (imgAspect > targetAspect) {
            // Wider than 2:1 -> constrain width
            cropW = (targetAspect / imgAspect) * 100;
        } else {
            // Taller than 2:1 -> constrain height
            cropH = (imgAspect / targetAspect) * 100;
        }

        setBox({
            x: (100 - cropW) / 2,
            y: (100 - cropH) / 2,
            width: cropW,
            height: cropH,
        });
    };

    const handleMouseDown = (e: React.MouseEvent) => {
        e.preventDefault();
        setDragging({
            startX: e.clientX,
            startY: e.clientY,
            origX: box.x,
            origY: box.y,
        });
    };

    React.useEffect(() => {
        if (!dragging) return;

        const onMouseMove = (e: MouseEvent) => {
            if (!containerRef.current) return;
            const rect = containerRef.current.getBoundingClientRect();
            const deltaXPct = ((e.clientX - dragging.startX) / rect.width) * 100;
            const deltaYPct = ((e.clientY - dragging.startY) / rect.height) * 100;

            const nextX = Math.max(0, Math.min(100 - box.width, dragging.origX + deltaXPct));
            const nextY = Math.max(0, Math.min(100 - box.height, dragging.origY + deltaYPct));

            setBox(prev => ({ ...prev, x: nextX, y: nextY }));
        };

        const onMouseUp = () => setDragging(null);

        window.addEventListener("mousemove", onMouseMove);
        window.addEventListener("mouseup", onMouseUp);
        return () => {
            window.removeEventListener("mousemove", onMouseMove);
            window.removeEventListener("mouseup", onMouseUp);
        };
    }, [dragging, box.width, box.height]);

    // Zoom slider scales the 2:1 crop box from 25% up to its max 2:1 fit
    const handleZoomChange = (scale: number) => {
        if (!naturalSize) return;
        const imgAspect = naturalSize.w / naturalSize.h;
        const targetAspect = 2;

        const maxW = imgAspect > targetAspect ? (targetAspect / imgAspect) * 100 : 100;
        const maxH = imgAspect > targetAspect ? 100 : (imgAspect / targetAspect) * 100;

        const newW = maxW * scale;
        const newH = maxH * scale;

        setBox(prev => ({
            width: newW,
            height: newH,
            x: Math.max(0, Math.min(100 - newW, prev.x + (prev.width - newW) / 2)),
            y: Math.max(0, Math.min(100 - newH, prev.y + (prev.height - newH) / 2)),
        }));
    };

    const handleSave = () => {
        settings.store.cropJson = JSON.stringify(box);
        updateBannerStyle();
        modalProps.onClose();
    };

    return (
        <ModalRoot {...modalProps}>
            <ModalHeader>
                <Forms.FormTitle tag="h4" style={{ margin: 0 }}>
                    Crop Media (2:1 Sidebar Aspect Ratio)
                </Forms.FormTitle>
                <ModalCloseButton onClick={modalProps.onClose} />
            </ModalHeader>

            <ModalContent style={{ padding: "16px", display: "flex", flexDirection: "column", gap: "12px" }}>
                <Text variant="text-sm/normal" color="text-muted">
                    Drag the highlighted 2:1 window to frame your GIF or picture.
                </Text>

                <div
                    ref={containerRef}
                    style={{
                        position: "relative",
                        width: "100%",
                        userSelect: "none",
                        overflow: "hidden",
                        borderRadius: "8px",
                        backgroundColor: "#111",
                    }}
                >
                    <img
                        src={mediaUrl}
                        onLoad={handleImageLoad}
                        alt="Crop Preview"
                        style={{
                            width: "100%",
                            height: "auto",
                            display: "block",
                            opacity: 0.35,
                        }}
                    />

                    {/* Bright 2:1 Cropped Window Overlay */}
                    <div
                        onMouseDown={handleMouseDown}
                        style={{
                            position: "absolute",
                            left: `${box.x}%`,
                            top: `${box.y}%`,
                            width: `${box.width}%`,
                            height: `${box.height}%`,
                            border: "2px solid var(--brand-500, #5865f2)",
                            boxShadow: "0 0 0 9999px rgba(0, 0, 0, 0.55)",
                            cursor: dragging ? "grabbing" : "grab",
                            boxSizing: "border-box",
                            overflow: "hidden",
                        }}
                    >
                        <img
                            src={mediaUrl}
                            alt=""
                            style={{
                                position: "absolute",
                                width: `${(100 / box.width) * 100}%`,
                                height: `${(100 / box.height) * 100}%`,
                                left: `${-(box.x / box.width) * 100}%`,
                                top: `${-(box.y / box.height) * 100}%`,
                                pointerEvents: "none",
                            }}
                        />
                    </div>
                </div>

                {/* Zoom / Crop Size Control */}
                <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    <Text variant="text-xs/semibold" style={{ minWidth: "70px" }}>
                        Crop Zoom:
                    </Text>
                    <input
                        type="range"
                        min={0.25}
                        max={1}
                        step={0.01}
                        defaultValue={1}
                        onChange={e => handleZoomChange(parseFloat(e.target.value))}
                        style={{ flex: 1 }}
                    />
                </div>
            </ModalContent>

            <ModalFooter>
                <Button onClick={handleSave} color={Button.Colors.BRAND}>
                    Apply 2:1 Crop
                </Button>
                <Button onClick={modalProps.onClose} look={Button.Looks.LINK} color={Button.Colors.PRIMARY}>
                    Cancel
                </Button>
            </ModalFooter>
        </ModalRoot>
    );
}

function openCropModal(mediaUrl: string) {
    openModal(modalProps => <CropModal mediaUrl={mediaUrl} modalProps={modalProps} />);
}

export default definePlugin({
    name: "SidebarGifBanner",
    description: "Pushes Friends, Nitro, Shop, and Quests down with a 2:1 cropped GIF or picture banner",
    authors: [{ name: "Pharphy", id: 1269662489658785895n }],
    settings,

    start() {
        updateBannerStyle();
    },

    stop() {
        document.getElementById(STYLE_ID)?.remove();
    },
});
