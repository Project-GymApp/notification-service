import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

export class LeakDetector {
  private readonly secrets = new Set<string>();
  private readonly captured: string[] = [];
  private restore: Array<() => void> = [];

  watch(...values: Array<string | undefined>): void {
    for (const v of values) {
      if (v && v.length >= 8) this.secrets.add(v);
    }
  }

  captureOutput(): void {
    const hook = (stream: NodeJS.WriteStream) => {
      const original = stream.write.bind(stream);
      stream.write = ((chunk: unknown, ...rest: unknown[]) => {
        this.captured.push(String(chunk));
        return (original as (...a: unknown[]) => boolean)(chunk, ...rest);
      }) as typeof stream.write;
      this.restore.push(() => {
        stream.write = original;
      });
    };
    hook(process.stdout);
    hook(process.stderr);

    for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      const original = console[level];
      console[level] = (...args: unknown[]) => {
        this.captured.push(args.map((a) => safeStringify(a)).join(' '));
        original(...args);
      };
      this.restore.push(() => {
        console[level] = original;
      });
    }
  }

  stopCapturing(): void {
    for (const undo of this.restore) undo();
    this.restore = [];
  }

  record(...blobs: unknown[]): void {
    for (const b of blobs) this.captured.push(safeStringify(b));
  }

  assertNoLeak(where: string): void {
    const haystack = this.captured.join('\n');
    const found = [...this.secrets].filter((s) => haystack.includes(s));
    if (found.length > 0) {
      throw new Error(
        `FR-034 violated on the "${where}" path: ${found.length} sensitive value(s) ` +
          `found in logs, traces, metrics or published notices. ` +
          `First 12 chars of each: ${found.map((f) => f.slice(0, 12) + '...').join(', ')}`,
      );
    }
  }

  assertNothingOnDisk(root: string, where: string): void {
    const skip = new Set(['node_modules', '.git', 'dist', 'coverage', 'tests']);
    const offenders: string[] = [];

    const walk = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        if (skip.has(entry)) continue;
        const full = join(dir, entry);
        const st = statSync(full);
        if (st.isDirectory()) {
          walk(full);
        } else if (st.size > 0 && st.size < 5_000_000) {
          const text = readFileSync(full, 'utf8');
          for (const s of this.secrets) {
            if (text.includes(s)) offenders.push(`${full} contains ${s.slice(0, 12)}...`);
          }
        }
      }
    };
    walk(root);

    if (offenders.length > 0) {
      throw new Error(
        `FR-029/FR-030 violated on the "${where}" path - sensitive material written to disk:\n` +
          offenders.join('\n'),
      );
    }
  }
}

function safeStringify(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}
