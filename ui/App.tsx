import { invoke } from "@tauri-apps/api/core";
import { RotateCcw, Sparkles, Terminal } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useAppStore } from "@/store/useAppStore";

function App() {
  const { count, rustMessage, increment, reset, setRustMessage } = useAppStore();

  async function handlePingRust() {
    try {
      const response = await invoke<string>("greet", { name: "fstore" });
      setRustMessage(response);
    } catch {
      setRustMessage("Đang chạy ở chế độ trình duyệt (chưa gắn Tauri runtime).");
    }
  }

  return (
    <main className="min-h-screen bg-background text-foreground flex items-center justify-center p-6">
      <Card className="w-full max-w-md">
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="text-xl">fstore</CardTitle>
            <Badge variant="secondary">Tauri v2</Badge>
          </div>
          <CardDescription>
            Khung dự án Desktop với Rust core, React, TypeScript, shadcn/ui và Zustand.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="flex items-center justify-between rounded-lg border bg-muted/40 px-4 py-3">
            <span className="text-sm text-muted-foreground">Zustand counter</span>
            <span className="text-lg font-semibold tabular-nums">{count}</span>
          </div>

          <div className="flex gap-2">
            <Button onClick={increment} className="flex-1">
              <Sparkles />
              Tăng ({count})
            </Button>
            <Button variant="outline" onClick={handlePingRust} className="flex-1">
              <Terminal />
              Gọi Rust
            </Button>
          </div>

          {rustMessage ? (
            <p className="rounded-md border bg-muted/50 px-3 py-2 text-sm text-muted-foreground">
              {rustMessage}
            </p>
          ) : null}
        </CardContent>

        <CardFooter className="justify-between border-t pt-4">
          <span className="text-xs text-muted-foreground">Sẵn sàng phát triển tính năng</span>
          <Button variant="ghost" size="sm" onClick={reset}>
            <RotateCcw />
            Đặt lại
          </Button>
        </CardFooter>
      </Card>
    </main>
  );
}

export default App;
