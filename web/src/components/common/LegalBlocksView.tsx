import { legalBlocks } from "./legal-blocks";
import { Fragment, type ReactNode } from "react";

function withMailLinks(text: string): ReactNode {
  return text.split(/([\w.+-]+@[\w-]+\.[\w.-]*\w)/).map((part, i) =>
    i % 2 ? (
      <a key={i} href={`mailto:${part}`} className="text-primary hover:underline">
        {part}
      </a>
    ) : (
      part
    ),
  );
}

export function LegalBlocks({ text }: { text: string }) {
  return (
    <>
      {legalBlocks(text).map((block, i) =>
        block.type === "p" ? (
          <p key={i} className="my-3">
            {block.lines.map((line, j) => (
              <Fragment key={j}>
                {j > 0 ? <br /> : null}
                {withMailLinks(line)}
              </Fragment>
            ))}
          </p>
        ) : block.type === "ul" ? (
          <ul key={i} className="my-3 list-disc space-y-1 pl-5">
            {block.items.map((item, j) => (
              <li key={j}>{withMailLinks(item)}</li>
            ))}
          </ul>
        ) : (
          <ol key={i} className="my-3 list-decimal space-y-1 pl-5">
            {block.items.map((item, j) => (
              <li key={j}>{withMailLinks(item)}</li>
            ))}
          </ol>
        ),
      )}
    </>
  );
}
