import { definePluginSettings } from "@api/Settings";
import { ModalCloseButton, ModalContent, ModalFooter, ModalHeader, ModalRoot, openModal } from "@utils/modal";
import definePlugin, { OptionType } from "@utils/types";
import { React } from "@webpack/common";

interface CropData {
    x: number;
    y: number;
    width: number;
    height: number;
}

const DEFAULT_CROP: CropData = { x: 0, y: 0, width: 100, height: 100 };
const BANNER_ID = "vencord-sidebar-media-banner-box";
const STYLE_ID = "vencord-sidebar-media-banner-style";
const TARGET_ASPECT = 500 / 300; // 500x300 (5:3 aspect ratio)

function isValidMediaUrl(url: string): boolean {
    const trimmed = url.trim();
    return /^https?:\/\/.+/i.test(trimmed) || /^data:image\/.+/i.test(trimmed);
}

const brandBtnStyle: React.CSSProperties = {
    backgroundColor: "var(--brand-500, #5865f2)",
    color: "#ffffff",
    border: "none",
    borderRadius: "4px",
    padding: "8px 16px",
    fontSize: "14px",
    fontWeight: 500,
    cursor: "pointer",
};

const linkBtnStyle: React.CSSProperties = {
    backgroundColor: "transparent",
    color: "var(--text-normal, #dbdee1)",
    border: "none",
    borderRadius: "4px",
    padding: "8px 16px",
    fontSize: "14px",
    fontWeight: 500,
    cursor: "pointer",
};

const settings = definePluginSettings({
    mediaUrl: {
        type: OptionType.STRING,
        description: "Paste a direct link to a GIF or picture (.gif, .png, .jpg, .webp) to open the 500x300 crop window",
        default: "",
        onChange: (newUrl: string) => {
            if (newUrl && isValidMediaUrl(newUrl)) {
                openCropModal(newUrl.trim());
            }
            syncBannerElement();
        },
    },
    recropButton: {
        type: OptionType.COMPONENT,
        description: "Adjust the 500x300 framing of your current GIF or picture",
        component: () => {
            const { mediaUrl } = settings.use(["mediaUrl"]);
            const valid = Boolean(mediaUrl && isValidMediaUrl(mediaUrl));

            return (
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px" }}>
                    <span style={{ fontSize: "14px", color: "var(--text-muted, #949ba4)" }}>
                        {valid ? "Re-open the 500x300 crop window for your current media." : "Paste a valid GIF or picture URL above first."}
                    </span>
                    <button
                        type="button"
                        disabled={!valid}
                        onClick={() => openCropModal(mediaUrl.trim())}
                        style={{
                            ...brandBtnStyle,
                            padding: "6px 12px",
                            fontSize: "13px",
                            opacity: valid ? 1 : 0.5,
                            cursor: valid ? "pointer" : "not-allowed",
                        }}
                    >
                        Re-crop Current Media
                    </button>
                </div>
            );
        },
    },
    cropJson: {
        type: OptionType.STRING,
        description: "Saved 500x300 crop coordinates (auto-updated by the crop window)",
        default: JSON.stringify(DEFAULT_CROP),
        onChange: syncBannerElement,
    },
});

function getCropData(): CropData {
    try {
        return JSON.parse(settings.store.cropJson || "") as CropData;
    } catch {
        return DEFAULT_CROP;
    }
}

function updateLayoutShift(bannerHeight: number) {
    let styleEl = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
    if (!styleEl) {
        styleEl = document.createElement("style");
        styleEl.id = STYLE_ID;
        document.head.appendChild(styleEl);
    }

    const shiftPx = bannerHeight > 0 ? Math.round(bannerHeight + 14) : 0;

    styleEl.textContent = `
        #${BANNER_ID} {
            width: min(500px, calc(100% - 16px));
            aspect-ratio: 500 / 300;
            max-height: 300px;
            margin: 8px auto 6px auto;
            border-radius: 8px;
            overflow: hidden;
            position: relative;
            z-index: 3;
            flex-shrink: 0;
            pointer-events: none;
            display: block;
        }
        #${BANNER_ID} img {
            position: absolute;
            max-width: none !important;
            max-height: none !important;
            pointer-events: none;
            display: block;
        }
        /* Push all virtualized items (Friends, Nitro, Shop, Quests, DMs) down by the banner height */
        [data-list-id^="private-channels"] [role="list"] {
            margin-top: ${shiftPx}px !important;
            margin-bottom: ${shiftPx}px !important;
        }
    `;
}

let resizeObserver: ResizeObserver | null = null;

function syncBannerElement() {
    const { mediaUrl } = settings.store;
    const existing = document.getElementById(BANNER_ID) as HTMLDivElement | null;

    if (!mediaUrl || !isValidMediaUrl(mediaUrl)) {
        existing?.remove();
        document.getElementById(STYLE_ID)?.remove();
        return;
    }

    const scroller = (
        document.querySelector('[data-list-id^="private-channels"]') ||
        document.querySelector('nav[aria-label*="Direct Messages" i] [class*="scroller"]') ||
        document.querySelector('[class*="privateChannels"] [class*="scroller"]')
    ) as HTMLElement | null;

    if (!scroller) return;

    let banner = existing;
    if (!banner) {
        banner = document.createElement("div");
        banner.id = BANNER_ID;
        const img = document.createElement("img");
        banner.appendChild(img);

        resizeObserver?.disconnect();
        resizeObserver = new ResizeObserver(entries => {
            for (const entry of entries) {
                const h = entry.contentRect.height;
                if (h > 0) updateLayoutShift(h);
            }
        });
        resizeObserver.observe(banner);
    }

    // Place banner inside the scroller before the virtualized [role="list"]
    const listContainer = scroller.querySelector('[role="list"]');
    if (listContainer && listContainer.parentElement) {
        if (banner.nextElementSibling !== listContainer) {
            listContainer.parentElement.insertBefore(banner, listContainer);
        }
    } else if (scroller.firstElementChild !== banner) {
        scroller.insertBefore(banner, scroller.firstElementChild);
    }

    const img = banner.querySelector("img") as HTMLImageElement;
    if (img.src !== mediaUrl.trim()) {
        img.src = mediaUrl.trim();
    }

    const crop = getCropData();
    img.style.width = `${(100 / crop.width) * 100}%`;
    img.style.height = `${(100 / crop.height) * 100}%`;
    img.style.left = `${-(crop.x / crop.width) * 100}%`;
    img.style.top = `${-(crop.y / crop.height) * 100}%`;

    const currentHeight = banner.getBoundingClientRect().height || 150;
    updateLayoutShift(currentHeight);
}

function CropModal({ mediaUrl, modalProps }: { mediaUrl: string; modalProps: any }) {
    const [naturalSize, setNaturalSize] = React.useState<{ w: number; h: number } | null>(null);
    const [box, setBox] = React.useState<CropData>(DEFAULT_CROP);
    const [dragging, setDragging] = React.useState<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
    const containerRef = React.useRef<HTMLDivElement>(null);

    const handleImageLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
        const img = e.currentTarget;
        const w = img.naturalWidth || 500;
        const h = img.naturalHeight || 300;
        setNaturalSize({ w, h });

        const imgAspect = w / h;

        let cropW = 100;
        let cropH = 100;

        if (imgAspect > TARGET_ASPECT) {
            cropW = (TARGET_ASPECT / imgAspect) * 100;
        } else {
            cropH = (imgAspect / TARGET_ASPECT) * 100;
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

    const handleZoomChange = (scale: number) => {
        if (!naturalSize) return;
        const imgAspect = naturalSize.w / naturalSize.h;

        const maxW = imgAspect > TARGET_ASPECT ? (TARGET_ASPECT / imgAspect) * 100 : 100;
        const maxH = imgAspect > TARGET_ASPECT ? 100 : (imgAspect / TARGET_ASPECT) * 100;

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
        syncBannerElement();
        modalProps.onClose();
    };

    return (
        <ModalRoot {...modalProps}>
            <ModalHeader>
                <h4 style={{ margin: 0, fontSize: "16px", fontWeight: 600, color: "var(--header-primary, #f2f3f5)", flex: 1 }}>
                    Crop Media (500x300 Sidebar Banner)
                </h4>
                <ModalCloseButton onClick={modalProps.onClose} />
            </ModalHeader>

            <ModalContent style={{ padding: "16px", display: "flex", flexDirection: "column", gap: "12px" }}>
                <span style={{ fontSize: "14px", color: "var(--text-muted, #949ba4)" }}>
                    Drag the highlighted 500x300 window to frame your GIF or picture.
                </span>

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

                <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    <span style={{ fontSize: "12px", fontWeight: 600, color: "var(--header-secondary, #b5bac1)", minWidth: "70px" }}>
                        Crop Zoom:
                    </span>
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

            <ModalFooter style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
                <button type="button" onClick={modalProps.onClose} style={linkBtnStyle}>
                    Cancel
                </button>
                <button type="button" onClick={handleSave} style={brandBtnStyle}>
                    Apply 500x300 Crop
                </button>
            </ModalFooter>
        </ModalRoot>
    );
}

function openCropModal(mediaUrl: string) {
    openModal(modalProps => <CropModal mediaUrl={mediaUrl} modalProps={modalProps} />);
}

let observer: MutationObserver | null = null;

export default definePlugin({
    name: "SidebarGifBanner",
    description: "Pushes Friends, Nitro, Shop, and Quests down with a 500x300 cropped GIF or picture banner",
    authors: [{ name: "Pharphy", id: 1269662489658785895n }],
    settings,

    start() {
        syncBannerElement();
        observer = new MutationObserver(() => syncBannerElement());
        observer.observe(document.body, { childList: true, subtree: true });
    },

    stop() {
        observer?.disconnect();
        observer = null;
        resizeObserver?.disconnect();
        resizeObserver = null;
        document.getElementById(BANNER_ID)?.remove();
        document.getElementById(STYLE_ID)?.remove();
    },
});
