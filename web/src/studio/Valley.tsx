import { memo } from "react";
const random = (i: number) => {
  const x = Math.sin((i + 25) * 74.153) * 4758.343;
  return x - Math.floor(x);
};
function Balloon({
  x,
  y,
  s,
  colors,
  delay = 0,
}: {
  x: number;
  y: number;
  s: number;
  colors: string[];
  delay?: number;
}) {
  const profile =
    "M-9 76 C-10 65 -50 37 -50 2 C-50 -26 -30 -43 0 -43 C30 -43 50 -26 50 2 C50 37 10 65 9 76Z";
  return (
    <g transform={`translate(${x},${y}) scale(${s})`}>
      <g className="sky-balloon" style={{ animationDelay: delay + "s" }}>
        <path
          d="M-9 72L-5 87H5L9 72M-5 74V88M5 74V88"
          stroke="#442548"
          fill="none"
          strokeWidth="1"
        />
        <path d={profile} fill={colors[0]} />
        {[0.87, 0.62, 0.32].map((scale, i) => (
          <path
            key={scale}
            d={profile}
            transform={`scale(${scale},1)`}
            fill={colors[(i + 1) % colors.length]}
          />
        ))}
        <path
          d="M-49 -9Q-27 -19 0 -19Q27 -19 49 -9L50 0 Q23 -8 0 -8Q-25 -8 -50 0Z"
          fill={colors[1]}
        />
        <path
          d="M-50 0 Q-20 -9 0 -8 Q20 -9 50 0 L48 17 Q20 24 0 24 Q-20 24 -48 17Z"
          fill={colors[0]}
        />
        <path d="M-48 17Q-5 30 48 17L45 26Q3 41 -45 26Z" fill={colors[1]} />
        {[-43, -33, -18, 0, 18, 33, 43].map((d, i) => (
          <path
            key={i}
            transform={`translate(${d} 8) scale(${1 - Math.abs(d) / 65} ${1 - Math.abs(d) / 90})`}
            d="M0 -16L9 0L0 16L-9 0Z"
            fill={colors[2]}
          />
        ))}
        {[-0.88, -0.62, -0.32, 0, 0.32, 0.62, 0.88].map((k) => (
          <path
            key={k}
            d={`M0 -43C${30 * k} -43 ${50 * k} -26 ${50 * k} 2 C${50 * k} 37 ${10 * k} 65 ${9 * k} 76`}
            fill="none"
            stroke="#39184e"
            opacity=".16"
            strokeWidth=".9"
          />
        ))}
        <path d={profile} fill="url(#air-volume)" />
        <path d="M-12 69H12L9 77H-9Z" fill={colors[0]} />
        <path d="M-6 86H6L5 94H-5Z" fill="#532c40" />
        <path d="M-6 86H6V89H-6Z" fill="#db883e" />
        <path d="M-1 82L0 76 2 82Z" fill="#ffe38e" />
      </g>
    </g>
  );
}
function Chimney({
  x,
  y,
  s,
  shadow,
  light,
}: {
  x: number;
  y: number;
  s: number;
  shadow: string;
  light: string;
}) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path d="M-39 104L-23 72 -15 49 -9 16 0 3 8 13 15 45 33 87 42 104Z" fill={light} />
      <path d="M-4 16L6 13 13 36 15 49 26 68 40 104 -22 104 -8 66 -1 45 2 29Z" fill={shadow} />
      <path d="M-15 15L-12 8 -5 0 2 -2 8 3 13 15 10 20 -5 21Z" fill={shadow} />
      <path d="M-15 15L-12 8 -4 0 3 -1 -5 10 -6 14Z" fill={light} />
      <path
        d="M-12 44L-8 28 -11 51 -18 64Z M-20 75L-10 57 -20 85 -27 91Z"
        opacity=".55"
        fill={shadow}
      />
      <path d="M-4 45v-6q2 -6 4 0v6zM-9 58v-4q1.8 -4 3 0v4z" fill="#472956" opacity=".72" />
    </g>
  );
}
const indigo = ["#4e2bb8", "#edbbff", "#ff856d"],
  cherry = ["#d63862", "#ffbc56", "#fff1cf"],
  ocean = ["#5131a8", "#71bddc", "#fff2cc"];
export const Valley = memo(function Valley({
  night,
  evening,
}: {
  night: boolean;
  evening: boolean;
}) {
  const sky = night
    ? ["#292064", "#6451ad", "#e093af"]
    : evening
      ? ["#b7a8f3", "#ffbeca", "#ffe4ad"]
      : ["#9dbbf9", "#f2c6e2", "#ffe2b9"];
  return (
    <svg
      className="sky-valley"
      viewBox="0 0 1100 228"
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="air-sky" x2="0" y2="1">
          {sky.map((c, i) => (
            <stop key={c} offset={i * 0.36} stopColor={c} />
          ))}
        </linearGradient>
        <linearGradient id="air-veil">
          <stop stopColor={night ? "#282147" : "#ece9ff"} />
          <stop offset=".26" stopColor={night ? "#29224a" : "#efeaff"} stopOpacity=".96" />
          <stop offset=".54" stopColor={night ? "#29224a" : "#fff0fe"} stopOpacity=".32" />
          <stop offset=".75" stopColor="#ffecdb" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="air-volume" x2="1" y2=".3">
          <stop stopColor="#fff3b6" stopOpacity=".82" />
          <stop offset=".4" stopColor="#ffdcad" stopOpacity=".05" />
          <stop offset=".64" stopColor="#59135c" stopOpacity=".08" />
          <stop offset="1" stopColor="#241248" stopOpacity=".72" />
        </linearGradient>
        <linearGradient id="air-ridge" x2="0" y2="1">
          <stop stopColor="#a469be" />
          <stop offset="1" stopColor="#6657af" />
        </linearGradient>
        <radialGradient id="air-glow">
          <stop stopColor="#fffcd4" stopOpacity=".95" />
          <stop offset="1" stopColor="#ffc091" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="air-mist" x2="0" y2="1">
          <stop stopColor="#ffd3bc" stopOpacity="0" />
          <stop offset=".62" stopColor="#f3989d" stopOpacity=".5" />
          <stop offset="1" stopColor="#6d3679" stopOpacity="0" />
        </linearGradient>
        <filter id="air-grain">
          <feTurbulence
            type="fractalNoise"
            baseFrequency=".82"
            numOctaves="3"
            stitchTiles="stitch"
          />
        </filter>
      </defs>
      <rect width="1100" height="228" fill="url(#air-sky)" />
      {night &&
        Array.from({ length: 65 }, (_, i) => (
          <circle
            key={i}
            cx={470 + random(i) * 645}
            cy={random(i + 88) * 120}
            r={random(i + 584) + 0.25}
            fill="white"
            opacity=".73"
          />
        ))}
      <circle cx="785" cy="126" r="173" fill="url(#air-glow)" opacity={night ? 0.28 : 1} />
      <circle cx="785" cy="126" r="41" fill={night ? "#f7f2ff" : "#fffbd9"} />
      {!night &&
        [
          [468, 45, 1.4],
          [719, 65, 0.69],
          [990, 43, 1.3],
          [598, 100, 0.6],
          [817, 114, 1.05],
        ].map(([x, y, s]) => (
          <path
            key={x}
            transform={`translate(${x} ${y}) scale(${s})`}
            d="M-74 0Q-62 -2 -41 -3Q-39 -9 -25 -8Q-12 -24 8 -9Q23 -12 29 -4Q54 -4 72 0L17 1 0 3Z"
            fill="#fff7e9"
            opacity=".53"
          />
        ))}
      <g fill="none" stroke={night ? "#fff2dc" : "#684681"} strokeWidth="1.6" strokeLinecap="round">
        {[
          [539, 67, 1],
          [556, 60, 0.65],
          [571, 74, 0.5],
          [988, 75, 0.72],
          [1001, 67, 0.4],
        ].map(([x, y, s]) => (
          <path
            key={x}
            d="M-7 -2Q-3 -3 0 1Q2 -4 7 -5"
            transform={`translate(${x},${y}) scale(${s})`}
          />
        ))}
      </g>
      <path
        d="M80 160L358 121 430 139 528 95 555 104 573 100 644 134 695 121 743 143 841 106 875 123 947 91 967 94 1035 53 1100 87V228H0Z"
        fill={night ? "#67509f" : "#bc91cf"}
        opacity=".74"
      />
      <path
        d="M412 147L528 95 557 105 530 103 504 121 503 115 458 139ZM977 90L1035 53 1068 70 1039 64 1041 73 1019 68Z"
        fill="#ffe4df"
        opacity=".63"
      />
      <path
        d="M0 135L250 127 323 133 424 105 492 127 510 121 620 150 659 138 758 167 872 128 902 140 1023 110 1100 85V228H0Z"
        fill="url(#air-ridge)"
        opacity=".66"
      />
      {[
        [464, 53, 0.29],
        [612, 34, 0.55],
        [698, 89, 0.28],
        [834, 54, 0.2],
        [914, 69, 1.09],
        [1040, 18, 0.4],
        [759, 20, 0.12],
      ].map(([x, y, s], i) => (
        <Balloon
          key={x}
          x={x}
          y={y}
          s={s}
          colors={[ocean, cherry, indigo, cherry, indigo, cherry, indigo][i]}
          delay={-i * 2.5}
        />
      ))}
      <path
        d="M300 136L420 116 451 132 488 129 522 144 583 151 629 156 673 172 775 184 874 159 950 161 1100 112V228H300Z"
        fill="#9157a9"
      />
      <g>
        {Array.from({ length: 26 }, (_, i) => {
          const x = 410 + i * 28;
          return (
            <Chimney
              key={i}
              x={x}
              y={125 + Math.sin((x - 535) / 150) * 36 + random(i + 81) * 14}
              s={0.22 + 0.26 * random(i + 91)}
              light="#f5b198"
              shadow="#ab649e"
            />
          );
        })}
      </g>
      <path
        d="M278 169L438 152 528 150 592 164 633 179 702 180 754 196 840 179 879 163 917 162 1010 143 1100 125V228H0Z"
        fill="#855099"
      />
      <rect width="1100" y="115" height="113" fill="url(#air-mist)" />
      <path
        d="M660 228L718 209 Q765 198 697 192T692 181Q669 188 708 190T776 197Q796 201 783 206L747 228"
        fill="#ffcb9f"
      />
      <path
        d="M371 221L427 172 489 161 563 170 623 192 653 200 717 228 M750 228L816 198 850 192 875 176 972 150 1030 160 1100 119V228"
        fill="#684087"
      />
      {[
        [439, 121, 0.68],
        [518, 123, 0.75],
        [572, 148, 0.48],
        [610, 163, 0.46],
        [874, 149, 0.55],
        [975, 109, 0.81],
        [1025, 89, 1.01],
        [1090, 59, 1.4],
      ].map(([x, y, s]) => (
        <Chimney key={x} x={x} y={y} s={s} light="#ffb283" shadow="#874581" />
      ))}
      {Array.from({ length: 57 }, (_, i) => {
        const x = 805 + random(94 + i) * 320,
          y = 183 - (x - 850) * 0.13 + i * 0.88,
          s = 0.42 + random(i + 132) * 0.86;
        return (
          <g key={i} transform={`translate(${x},${y}) scale(${s})`}>
            <path d="M0 0H18L28 5V19H0Z" fill="#5d356c" />
            <path d="M0 0H17V19H0Z" fill={["#ffc092", "#e78a86", "#ffdda9"][i % 3]} />
            <path d="M-2 0L3 -4H20L29 4L16 0Z" fill="#a14869" />
            <path d="M3 5h3v4H3ZM10 5h3v4h-3ZM5 19v-5q2 -4 4 0v5" fill="#703765" />
            <path d="M20 7h3v4h-3Z" fill="#ffd494" />
          </g>
        );
      })}
      <path
        d="M0 228V134L332 156 409 164 440 173 502 171 543 194 585 197 664 228ZM807 228L876 205 921 208 997 185 1034 179 1100 167V228Z"
        fill="#483179"
      />
      {Array.from({ length: 47 }, (_, i) => {
        const x = i < 23 ? 385 + random(i + 16) * 217 : 894 + random(i + 38) * 224;
        const y = x < 700 ? 176 + (x - 427) * 0.23 : 210 - (x - 900) * 0.17;
        const s = 0.31 + random(999 + i) * 1.32;
        return (
          <path
            key={i}
            transform={`translate(${x},${y + 6}) scale(${s})`}
            d="M-3 0Q-6 -10 0 -34Q7 -12 3 0Z"
            fill={["#41306b", "#6a3577", "#3c296c"][i % 3]}
          />
        );
      })}
      <path
        d="M336 228L431 183 493 194 537 214 593 228M918 228Q978 193 1017 201T1100 176V228"
        fill="#342660"
      />
      {night && <rect width="1100" height="228" fill="#170e52" opacity=".38" />}
      <rect width="1100" height="228" fill="url(#air-veil)" />
      <rect
        width="1100"
        height="228"
        filter="url(#air-grain)"
        opacity=".085"
        style={{ mixBlendMode: "multiply" }}
      />
    </svg>
  );
});
