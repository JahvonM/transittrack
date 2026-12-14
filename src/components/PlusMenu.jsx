import React, { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { haptics } from "@/lib/haptics";

// One "+" that opens a short list of things you can add. The plus turns into a
// cross while the menu is open. items: [{ label, icon?, onSelect }]. Use it where a
// screen has several "add" actions, so they sit behind one button instead of
// swapping a different button into the same spot.
export default function PlusMenu({ label = "Add", items, align = "end", ...props }) {
  const [open, setOpen] = useState(false);
  return (
    <DropdownMenu open={open} onOpenChange={(v) => { setOpen(v); haptics.tap(); }}>
      <DropdownMenuTrigger asChild>
        <Button {...props}>
          <Plus className={`h-4 w-4 transition-transform duration-200 [transition-timing-function:cubic-bezier(.34,1.56,.64,1)] motion-reduce:transition-none ${open ? "rotate-45" : ""}`} aria-hidden="true" />
          {label}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="min-w-44">
        {items.map(({ label: text, icon: Icon, onSelect }) => (
          <DropdownMenuItem key={text} onSelect={() => { haptics.selection(); onSelect(); }} className="gap-2">
            {Icon && <Icon className="h-4 w-4 text-muted-foreground" aria-hidden="true" />}
            {text}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
