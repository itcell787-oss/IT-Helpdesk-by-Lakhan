import { jsPDF } from 'jspdf';
import { Organization } from '../types';

export interface LoadedPdfLogo {
  dataUrl: string;
  format: 'PNG' | 'JPEG';
  width: number;
  height: number;
}

/**
 * Returns the configured Branding & Identity Product / Helpdesk Title
 * (falls back cleanly to organization name or generic IT Helpdesk).
 */
export function getBrandTitle(organization?: Organization | null): string {
  const productName = organization?.branding?.productName?.trim();
  if (productName) return productName;
  const orgName = organization?.name?.trim();
  if (orgName) return orgName;
  return 'IT Helpdesk';
}

/**
 * Validates and returns a safe branding logo URL (allows raster data URIs and http/https/relative paths,
 * rejecting javascript: or SVG data URIs to prevent script injection in print windows).
 */
export function getSafeBrandLogoUrl(organization?: Organization | null): string | undefined {
  const raw = organization?.branding?.logoUrl?.trim();
  if (!raw) return undefined;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i.test(raw)) {
    return raw;
  }
  if (/^https?:\/\//i.test(raw) || (raw.startsWith('/') && !raw.startsWith('//'))) {
    return raw;
  }
  return undefined;
}

/**
 * Generates a clean filesystem-safe slug from the Branding & Identity title for exported files.
 */
export function getBrandFileSlug(organization?: Organization | null): string {
  const title = getBrandTitle(organization);
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  return slug || 'it_helpdesk';
}

/**
 * Safely escapes HTML entities for print document templates.
 */
export function escapeBrandHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Loads a safe branding logo into a jsPDF-compatible raster data URL with natural dimensions.
 * Never throws and times out safely so PDF downloads always succeed even if a remote URL blocks CORS.
 */
export async function loadLogoForPdf(logoUrl?: string): Promise<LoadedPdfLogo | null> {
  if (!logoUrl) return null;
  if (typeof window === 'undefined' || typeof Image === 'undefined') return null;

  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: LoadedPdfLogo | null) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };

    const timer = window.setTimeout(() => finish(null), 2500);

    try {
      const img = new Image();
      if (/^https?:\/\//i.test(logoUrl)) {
        img.crossOrigin = 'anonymous';
      }
      img.onload = () => {
        window.clearTimeout(timer);
        try {
          const natW = img.naturalWidth || img.width || 120;
          const natH = img.naturalHeight || img.height || 40;
          const maxDim = 320;
          const scale = Math.min(1, maxDim / Math.max(natW, natH));
          const targetW = Math.max(1, Math.round(natW * scale));
          const targetH = Math.max(1, Math.round(natH * scale));

          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            finish(null);
            return;
          }
          ctx.clearRect(0, 0, targetW, targetH);
          ctx.drawImage(img, 0, 0, targetW, targetH);
          const pngDataUrl = canvas.toDataURL('image/png');
          finish({
            dataUrl: pngDataUrl,
            format: 'PNG',
            width: targetW,
            height: targetH,
          });
        } catch {
          // Canvas tainted by CORS or unsupported image; fallback cleanly if direct PNG/JPEG data URI
          const directMatch = logoUrl.match(/^data:image\/(png|jpeg|jpg);base64,/i);
          if (directMatch) {
            finish({
              dataUrl: logoUrl,
              format: directMatch[1].toLowerCase() === 'png' ? 'PNG' : 'JPEG',
              width: img.naturalWidth || 120,
              height: img.naturalHeight || 40,
            });
          } else {
            finish(null);
          }
        }
      };
      img.onerror = () => {
        window.clearTimeout(timer);
        finish(null);
      };
      img.src = logoUrl;
    } catch {
      window.clearTimeout(timer);
      finish(null);
    }
  });
}

/**
 * Draws a branded Page-1 header banner in jsPDF featuring the configured
 * Branding & Identity logo (on the left) and Product / Helpdesk Title.
 */
export function drawPdfBrandHeader(
  doc: jsPDF,
  opts: {
    brandTitle: string;
    subtitle: string;
    rightBadge?: string;
    logo?: LoadedPdfLogo | null;
    bannerHeight?: number;
  }
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const bannerH = opts.bannerHeight ?? 24;

  // Brand banner background
  doc.setFillColor(14, 165, 233); // Cyan 600
  doc.rect(0, 0, pageWidth, bannerH, 'F');

  let textStartX = 14;

  // Draw logo on page 1 if available
  if (opts.logo?.dataUrl) {
    try {
      const maxLogoH = bannerH - 6;
      const maxLogoW = 36;
      const aspect = opts.logo.width / Math.max(1, opts.logo.height);
      let drawH = maxLogoH;
      let drawW = drawH * aspect;
      if (drawW > maxLogoW) {
        drawW = maxLogoW;
        drawH = drawW / Math.max(0.1, aspect);
      }

      const boxPad = 1.6;
      const boxW = drawW + boxPad * 2;
      const boxH = drawH + boxPad * 2;
      const boxX = 12;
      const boxY = (bannerH - boxH) / 2;

      doc.setFillColor(255, 255, 255);
      doc.roundedRect(boxX, boxY, boxW, boxH, 2, 2, 'F');
      doc.addImage(
        opts.logo.dataUrl,
        opts.logo.format,
        boxX + boxPad,
        boxY + boxPad,
        drawW,
        drawH
      );
      textStartX = boxX + boxW + 5;
    } catch {
      textStartX = 14;
    }
  }

  // Brand Product / Helpdesk Title
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.text(opts.brandTitle.slice(0, 64), textStartX, 11);

  // Report Subtitle
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(opts.subtitle.slice(0, 95), textStartX, 18);

  // Optional right-aligned badge (e.g. Ticket ID)
  if (opts.rightBadge) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text(opts.rightBadge, pageWidth - 14, 14.5, { align: 'right' });
  }

  return bannerH;
}

/**
 * Draws a branded PDF footer on the current page (or every page if allPages=true).
 */
export function drawPdfBrandFooter(
  doc: jsPDF,
  opts: {
    brandTitle: string;
    suffix: string;
    rightText?: string;
    allPages?: boolean;
  }
): void {
  const pageCount = doc.getNumberOfPages();
  const startPage = opts.allPages ? 1 : pageCount;
  for (let p = startPage; p <= pageCount; p++) {
    if (opts.allPages) doc.setPage(p);
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const footerY = pageHeight - 8;

    doc.setDrawColor(226, 232, 240);
    doc.line(14, footerY - 4, pageWidth - 14, footerY - 4);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    doc.text(`${opts.brandTitle} • ${opts.suffix}`, 14, footerY);
    const rightLabel = opts.rightText ?? `Page ${p} of ${pageCount}`;
    doc.text(rightLabel, pageWidth - 14, footerY, { align: 'right' });
  }
}
