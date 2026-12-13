export function hidden(): Promise<string> {
  if (!process.stdin.isTTY) throw Error("Interactive terminal required");
  process.stdout.write("Password (hidden): ");
  process.stdin.setRawMode(true);
  process.stdin.resume();
  return new Promise((resolve, reject) => {
    let value = "";
    function receive(chunk: Buffer) {
      for (const key of chunk.toString()) {
        if (["\u0003", "\r", "\n"].includes(key)) {
          process.stdin.off("data", receive);
          process.stdin.setRawMode(false);
          process.stdin.pause();
          console.log();
          if (key === "\u0003") reject(Error("Cancelled"));
          else resolve(value);
          return;
        }
        if (key === "\u007f" || key === "\b") value = value.slice(0, -1);
        else value += key;
      }
    }
    process.stdin.on("data", receive);
  });
}
