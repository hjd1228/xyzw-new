export interface ResourceMetricItem {
  key: string;
  label: string;
  icon: string;
  value: string;
  delta?: string;
  negative?: boolean;
}

export const CORE_ASSET_METRICS: readonly ResourceMetricItem[] = [
  {
    key: "diamond",
    label: "金砖",
    icon: "/icons/resources/diamond.png",
    value: "17.48万",
    delta: "+3,705",
  },
  {
    key: "colored-jade",
    label: "彩玉",
    icon: "/icons/resources/colored-jade.png",
    value: "70",
  },
  {
    key: "recruit-token",
    label: "招募令",
    icon: "/icons/resources/recruit-token.png",
    value: "6,976",
    delta: "+5",
  },
  {
    key: "salty-fish-coin",
    label: "咸鱼币",
    icon: "/icons/resources/salty-fish-coin.png",
    value: "59",
    delta: "-1",
    negative: true,
  },
  {
    key: "gold",
    label: "金币",
    icon: "/icons/resources/gold.png",
    value: "2500.05亿",
    delta: "+2.71亿",
  },
];

export const GROWTH_MATERIAL_METRICS: readonly ResourceMetricItem[] = [
  {
    key: "white-jade",
    label: "白玉",
    icon: "/icons/resources/white-jade.png",
    value: "33.03万",
    delta: "+3,907",
  },
  {
    key: "advance-stone",
    label: "进阶石",
    icon: "/icons/resources/advance-stone.png",
    value: "901.28万",
    delta: "+3,841",
  },
  {
    key: "iron",
    label: "精铁",
    icon: "/icons/resources/iron.png",
    value: "47.26万",
    delta: "+4,102",
  },
  {
    key: "nightmare-crystal",
    label: "梦魇水晶",
    icon: "/icons/resources/nightmare-crystal.png",
    value: "9.01万",
    delta: "+6,159",
  },
  {
    key: "pearl",
    label: "珍珠",
    icon: "/icons/resources/pearl.png",
    value: "268",
  },
  {
    key: "resurrection-pill",
    label: "复活丹",
    icon: "/icons/resources/resurrection-pill.png",
    value: "17",
  },
  {
    key: "spirit-shell",
    label: "灵贝",
    icon: "/icons/resources/spirit-shell.png",
    value: "180",
  },
  {
    key: "red-jade",
    label: "红玉",
    icon: "/icons/resources/red-jade.png",
    value: "26",
  },
  {
    key: "blue-jade",
    label: "蓝玉",
    icon: "/icons/resources/blue-jade.png",
    value: "8,270",
    delta: "+200",
  },
  {
    key: "fish-pearl",
    label: "灵珠",
    icon: "/icons/resources/fish-pearl.png",
    value: "0",
  },
];

export const GAMEPLAY_PROP_METRICS: readonly ResourceMetricItem[] = [
  {
    key: "gold-fishing-rod",
    label: "黄金鱼竿",
    icon: "/icons/resources/gold-fishing-rod.png",
    value: "706",
  },
  {
    key: "normal-fishing-rod",
    label: "普通鱼竿",
    icon: "/icons/resources/normal-fishing-rod.png",
    value: "5,079",
  },
  {
    key: "arena-ticket",
    label: "竞技场票",
    icon: "/icons/resources/arena-ticket.png",
    value: "6,540",
    delta: "+7",
  },
  {
    key: "wooden-chest",
    label: "木宝箱",
    icon: "/icons/resources/wooden-chest.png",
    value: "594",
    delta: "+19",
  },
  {
    key: "bronze-chest",
    label: "青铜宝箱",
    icon: "/icons/resources/bronze-chest.png",
    value: "1,123",
    delta: "+19",
  },
  {
    key: "golden-chest",
    label: "黄金宝箱",
    icon: "/icons/resources/golden-chest.png",
    value: "237",
  },
  {
    key: "platinum-chest",
    label: "铂金宝箱",
    icon: "/icons/resources/platinum-chest.png",
    value: "1,065",
    delta: "+1",
  },
  {
    key: "diamond-chest",
    label: "钻石宝箱",
    icon: "/icons/resources/diamond-chest.png",
    value: "0",
  },
];

export const RESOURCE_CONSUMPTION_CHIPS = [
  { key: "wooden-chest", label: "木箱", icon: "/icons/resources/wooden-chest.png", count: 594 },
  { key: "bronze-chest", label: "青铜箱", icon: "/icons/resources/bronze-chest.png", count: 1123 },
  { key: "golden-chest", label: "黄金箱", icon: "/icons/resources/golden-chest.png", count: 237 },
  { key: "platinum-chest", label: "铂金箱", icon: "/icons/resources/platinum-chest.png", count: 1065 },
  { key: "normal-fishing-rod", label: "普通鱼竿", icon: "/icons/resources/normal-fishing-rod.png", count: 5079 },
  { key: "gold-fishing-rod", label: "黄金鱼竿", icon: "/icons/resources/gold-fishing-rod.png", count: 706 },
  { key: "recruit-token", label: "招募令", icon: "/icons/resources/recruit-token.png", count: 6976 },
  { key: "arena-ticket", label: "竞技场票", icon: "/icons/resources/arena-ticket.png", count: 6540 },
] as const;
