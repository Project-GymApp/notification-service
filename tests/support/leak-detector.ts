import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The machinery behind spec FR-034.
 *
 * A delivery handles the most sensitive payload in the platform: a capability
 * that lets its holder set a staff member's password. None of it may survive
 * the attempt - not on the success path, and not on any failure path, which is
 * the one people get wrong because keeping a failed payload "to look at" feels
 * responsible.
 *
 * This records every sensitive value a test introduces, then searches
 * everywhere the service could plausibly have put one.
 */
export class LeakDetector {
  private readonly secrets = new Set<string>();
  private readonly captured: string[] = [];
  private restore: Array<() => void> = [];

  /** Register a value that must not appear anywhere afterwards. */
  watch(...values: Array<string | undefined>): void {
    for (const v of values) {
      // Short values would false-positive against unrelated text.
      if (v && v.length >= 8) this.secrets.add(v);
    }
  }

  /**
   * Capture everything written to stdout, stderr and console.
   *
   * This is the failure mode worth most of the effort: a logger or an error
   * handler serialising the payload defeats the design while every other test
   * still passes.
   */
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

  /** Anything the service emitted - notices, metrics, provider calls. */
  record(...blobs: unknown[]): void {
    for (const b of blobs) this.captured.push(safeStringify(b));
  }

  /**
   * Fails naming the secret and where it surfaced. `where` is the test's own
   * description of the path exercised, so a failure says which of the four
   * settle paths leaked rather than only that one did.
   */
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

  /**
   * Walks the working tree looking for a secret written to disk.
   *
   * The service owns no datastore (FR-029), so the correct result is that
   * nothing it could have written exists. This catches a debug dump, a crash
   * file or a cache someone added locally.
   */
  assertNothingOnDisk(root: string, where: string): void {
    // `tests` is skipped because that is where the fixtures are declared -
    // the literal lives in the spec file by definition, and flagging it would
    // make the check useless rather than strict. `src` is NOT skipped: a
    // hard-coded secret there would be a real finding.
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
    // Deliberately honours toJSON, because that is exactly what a real logger
    // does - and DeliveryPayload.toJSON redacting itself is the control being
    // tested. A detector that bypassed it would pass a service that leaks.
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}
