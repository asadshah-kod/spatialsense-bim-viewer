/**
 * Rendered-frame statistics. With on-demand rendering the interesting numbers are:
 * how many frames we actually render (0 at rest), and how long consecutive frames take while
 * the camera moves. rAF ticks that don't render are not counted.
 */
export class FrameStats {
  private renderTimes: number[] = []; // timestamps of rendered frames (last ~2 s)
  private intervals: number[] = []; // intervals between back-to-back rendered frames
  private cpu: number[] = [];
  total = 0;

  record(now: number, cpuMs: number, continuous: boolean): number | null {
    const prev = this.renderTimes[this.renderTimes.length - 1];
    this.renderTimes.push(now);
    while (this.renderTimes.length && now - this.renderTimes[0]! > 2000) this.renderTimes.shift();
    this.cpu.push(cpuMs);
    if (this.cpu.length > 120) this.cpu.shift();
    this.total++;
    let interval: number | null = null;
    // only consecutive frames count as an interval (a frame after an idle gap is not "slow")
    if (prev != null && continuous && now - prev < 250) {
      interval = now - prev;
      this.intervals.push(interval);
      if (this.intervals.length > 240) this.intervals.shift();
    }
    return interval;
  }

  fps(now: number): number {
    return this.renderTimes.filter((t) => now - t <= 1000).length;
  }

  intervalAvg(): number | null {
    const recent = this.intervals.slice(-60);
    return recent.length ? recent.reduce((s, x) => s + x, 0) / recent.length : null;
  }

  intervalP95(): number | null {
    if (this.intervals.length < 5) return null;
    const s = [...this.intervals].sort((a, b) => a - b);
    return s[Math.min(s.length - 1, Math.floor(s.length * 0.95))]!;
  }

  cpuAvg(): number {
    return this.cpu.length ? this.cpu.reduce((s, x) => s + x, 0) / this.cpu.length : 0;
  }

  reset(): void {
    this.renderTimes = [];
    this.intervals = [];
    this.cpu = [];
    this.total = 0;
  }
}
