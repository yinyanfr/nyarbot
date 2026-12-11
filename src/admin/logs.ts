const records: { seq: number; time: number; level: number; message: string }[] = [];
let seq = 0;

/** Intentionally omit all structured payloads, stack traces and chat/user data. */
export function adminLogStream() {
  return {
    write(chunk: string) {
      try {
        const entry = JSON.parse(chunk) as { time: number; level: number; msg?: string };
        let message = String(entry.msg ?? "")
          .replace(/https?:\/\/\S+/gu, "[URL]")
          .replace(/\b\d{5,}:[\w-]+\b/gu, "[TOKEN]")
          .replace(/(?:Bearer|token|password|secret|api[_-]?key)\s*[:= ]\s*\S+/giu, "[REDACTED]")
          .slice(0, 300);
        for (const [name, value] of Object.entries(process.env)) {
          if (value && value.length >= 6 && /TOKEN|SECRET|PASSWORD|PASSPHRASE|API_KEY/u.test(name))
            message = message.replaceAll(value, "[REDACTED]");
        }
        records.push({ seq: ++seq, time: entry.time, level: entry.level, message });
        if (records.length > 300) records.shift();
      } catch {
        // Logging must never break the bot.
      }
    },
  };
}

export function getAdminLogs(after = 0) {
  return records.filter((entry) => entry.seq > after).slice(-100);
}
