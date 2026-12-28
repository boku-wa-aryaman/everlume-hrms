import { Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { PhotoService } from '../../services/photo.service';

@Component({
  selector: 'app-photo-crop',
  templateUrl: './photo-crop.html',
  styleUrl: './photo-crop.scss',
})
export class PhotoCrop {
  readonly photos = inject(PhotoService);
  private readonly imageRef = viewChild<ElementRef<HTMLImageElement>>('cropImage');

  readonly stage = 320;
  readonly crop = 236;
  readonly zoom = signal(1);
  readonly minZoom = signal(1);
  readonly offsetX = signal(0);
  readonly offsetY = signal(0);
  readonly busy = signal(false);
  readonly ready = signal(false);

  private naturalWidth = 0;
  private naturalHeight = 0;
  private drag: { x: number; y: number; ox: number; oy: number } | null = null;

  imageStyle() {
    return {
      width: `${this.naturalWidth * this.zoom()}px`,
      height: `${this.naturalHeight * this.zoom()}px`,
      transform: `translate(calc(-50% + ${this.offsetX()}px), calc(-50% + ${this.offsetY()}px))`,
    };
  }

  onLoad(event: Event) {
    const image = event.target as HTMLImageElement;
    this.naturalWidth = image.naturalWidth;
    this.naturalHeight = image.naturalHeight;
    const cover = Math.max(this.crop / this.naturalWidth, this.crop / this.naturalHeight);
    this.minZoom.set(cover);
    this.zoom.set(cover);
    this.offsetX.set(0);
    this.offsetY.set(0);
    this.ready.set(true);
  }

  onZoom(event: Event) {
    this.zoom.set(Number((event.target as HTMLInputElement).value));
    this.clamp();
  }

  onWheel(event: WheelEvent) {
    event.preventDefault();
    const next = this.zoom() * (event.deltaY < 0 ? 1.06 : 0.94);
    this.zoom.set(Math.min(this.minZoom() * 3, Math.max(this.minZoom(), next)));
    this.clamp();
  }

  onPointerDown(event: PointerEvent) {
    try {
      (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is optional; dragging still updates the selected area.
    }
    this.drag = { x: event.clientX, y: event.clientY, ox: this.offsetX(), oy: this.offsetY() };
  }

  onPointerMove(event: PointerEvent) {
    if (!this.drag) {
      return;
    }
    this.offsetX.set(this.drag.ox + event.clientX - this.drag.x);
    this.offsetY.set(this.drag.oy + event.clientY - this.drag.y);
    this.clamp();
  }

  onPointerUp() {
    this.drag = null;
  }

  cancel() {
    this.ready.set(false);
    this.photos.cancelCrop();
  }

  confirm() {
    const image = this.imageRef()?.nativeElement;
    if (!image || !this.ready()) {
      return;
    }
    const zoom = this.zoom();
    const left = this.stage / 2 + this.offsetX() - (this.naturalWidth * zoom) / 2;
    const top = this.stage / 2 + this.offsetY() - (this.naturalHeight * zoom) / 2;
    const cropLeft = (this.stage - this.crop) / 2;
    const cropTop = (this.stage - this.crop) / 2;
    const size = this.crop / zoom;
    const sx = (cropLeft - left) / zoom;
    const sy = (cropTop - top) / zoom;

    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const context = canvas.getContext('2d');
    if (!context) {
      this.photos.error.set('Unable to prepare the photo.');
      return;
    }
    context.drawImage(image, sx, sy, size, size, 0, 0, 512, 512);
    this.busy.set(true);
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          this.busy.set(false);
          this.photos.error.set('Unable to prepare the photo.');
          return;
        }
        const file = new File([blob], 'profile.jpg', { type: 'image/jpeg' });
        this.photos.upload(file).subscribe({
          next: () => {
            this.busy.set(false);
            this.ready.set(false);
            this.photos.cancelCrop();
          },
          error: () => this.busy.set(false),
        });
      },
      'image/jpeg',
      0.92,
    );
  }

  private clamp() {
    const zoom = this.zoom();
    const maxX = Math.max(0, (this.naturalWidth * zoom - this.crop) / 2);
    const maxY = Math.max(0, (this.naturalHeight * zoom - this.crop) / 2);
    this.offsetX.set(Math.min(maxX, Math.max(-maxX, this.offsetX())));
    this.offsetY.set(Math.min(maxY, Math.max(-maxY, this.offsetY())));
  }
}
