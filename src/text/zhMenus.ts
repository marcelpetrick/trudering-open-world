// SPDX-License-Identifier: GPL-3.0-or-later
/** REQ-084: the Chinese texts of the dialogs, in the pattern of enMenus.ts. */
import type { MenuTexts } from "./language";
import { words } from "./words";

const { list, num } = words("zh");
/** "25 和 50": the browser writes it without the spaces beside the numbers. */
const spaced = (numbers: readonly string[]) => list(numbers).replace("和", " 和 ");

const errand = "3 秒内按两次停止正在进行的任务；任务完成后，按一下关闭结果";
const vehicles = "选择红色汽车、沙滩车、坦克、校车或儿童自行车，以及它的颜色（停车时）";
const options =
  "语言、文字大小、时间、车辆损坏、警察追捕、逮捕场面、地图转动、速度表、流畅画面和技术信息";
const everywhere = (text: string) => ({ walk: text, car: text, fly: text });

export const zhMenus: MenuTexts = {
  help: {
    title: "帮助",
    summary:
      "Trudering 开放世界是一款浏览器游戏，场景是慕尼黑的 Trudering 和 Waldtrudering。" +
      "房屋、树木、地形和街道都根据巴伐利亚测绘局和 OpenStreetMap 的开放地图数据制作。",
    buttons: {
      about: "关于",
      map: "地图",
      vehicles: "车辆",
      options: "选项",
      news: "新内容",
      sources: "来源和许可",
    },
    keys: "按键",
    keyHeads: ["按键", "步行", "驾驶", "飞行"],
    or: "或",
    touch: "触屏",
    touchHeads: ["操作", "作用"],
    settings: "设置",
    settingHeads: ["设置", "作用"],
    decals:
      "车辆菜单（{vehicles}）和喷漆菜单（{paint}，在修车厂旁）还可以给车贴上图案：赛车条纹、爱心或号码。每辆车保留自己的图案。",
    rows: {
      move: {
        keys: "{keys}",
        walk: "向前走和向后走",
        car: "踩油门、刹车和倒车",
        fly: "向前飞和向后飞",
      },
      call: { keys: "{keys}（短按）", walk: "叫车：车会开到你身边；按住 {back} 向后走" },
      turn: { keys: "{keys}", walk: "向左走和向右走", car: "转向", fly: "向左转和向右转" },
      run: {
        keys: "{keys}",
        walk: "跑步；在弹跳杆上：跳得更快",
        car: "按住加速：加速度为平时的五倍，最多 5 秒",
        fly: "飞得更快",
      },
      look: {
        keys: "拖动鼠标、滚轮",
        walk: "看四周、缩放",
        car: "拖动看四周；行驶时 2 秒后视角自动转回",
        fly: "看四周、缩放",
      },
      back: { keys: "{keys}（按住）", car: "直接向后看" },
      jump: { keys: "{keys}", walk: "在弹跳杆上：按住可以大跳", car: "手刹", fly: "上升（按住）" },
      repair: {
        keys: "{keys}（按住）",
        walk: "修理 4 m 以内的车",
        car: "修车：3 秒内从 0 到 100%",
      },
      honk: {
        keys: "{keys}",
        walk: "在弹跳杆上：按喇叭",
        car: "按喇叭；骑自行车时：按车铃",
        fly: "按喇叭",
      },
      fire: { keys: "{keys}", car: "在坦克里：发射颜料弹", fly: "投下气球" },
      load: { keys: "{keys}", fly: "气球里装水或颜料" },
      enter: {
        keys: "{keys}",
        walk: "上车（离车 4 m 以内，在弹跳杆上也可以）；开走停着的车；想借自行车，走到它旁边就行",
        car: "下车",
      },
      vehicles: { keys: "{keys}", ...everywhere(vehicles) },
      pogo: { keys: "{keys}", walk: "骑上弹跳杆或下来" },
      picnic: { keys: "{keys}", walk: "摆好或收拾野餐（会先从弹跳杆上下来）" },
      errand: {
        keys: "{keys}",
        walk: `接受新任务；${errand}；面对房门时：进去或出去；在那里 {use} 只管门，要接任务请离开门口；在运动场：给乌鸦扔花生，除非有任务可接或刚完成；要停止正在进行的任务，请先离开场地`,
        car: `接受新任务；${errand}；在比赛起点：开始比赛；比赛中：停止比赛，都优先于任务`,
        fly: errand,
      },
      paint: { keys: "{keys}", car: "在修车厂旁给车喷漆", fly: "下降（按住）" },
      plane: {
        keys: "{keys}",
        walk: "驾驶玩具飞机起飞",
        car: "驾驶玩具飞机起飞",
        fly: "离开飞机：在地面上会站在飞机旁，在空中会打开降落伞",
      },
      sound: { keys: "{keys}", ...everywhere("关闭或打开声音") },
      map: { keys: "{keys}", ...everywhere("显示或隐藏带路线的大地图；点击它可以设定目标") },
      help: { keys: "{keys} 或 Esc", ...everywhere("显示或隐藏这个帮助") },
      about: {
        keys: "{keys}",
        ...everywhere("显示或隐藏“关于”：游戏的作者、项目链接和程序库"),
      },
      options: { keys: "{keys}", ...everywhere(`显示或隐藏选项：${options}`) },
      news: { keys: "{keys}", ...everywhere("显示或隐藏“新内容”：每个版本及其日期和时间") },
      minimap: { keys: "{keys}", ...everywhere("显示或隐藏你周围街道的地图") },
    },
    gestures: {
      stick: {
        gesture: "左侧摇杆",
        effect: "行走、转向或飞行；推到底可以跑步或飞得更快",
      },
      drag: { gesture: "在右侧拖动", effect: "看四周" },
      pinch: { gesture: "双指捏合", effect: "缩放" },
      walk: {
        gesture: "步行按钮",
        effect: "上车、开走（在停着的车旁）、叫车（车离你超过 8 m 时）、飞行、野餐、弹跳杆",
      },
      pogo: { gesture: "弹跳杆按钮", effect: "跳跃（按住可以大跳）、喇叭、步行（下来）" },
      car: {
        gesture: "驾驶按钮",
        effect:
          "油门、刹车、加速（按住）、手刹、下车、喇叭（骑自行车时是车铃）、修理（按住）、喷漆（在修车厂旁）、发射（在坦克里）",
      },
      fly: {
        gesture: "飞行按钮",
        effect:
          "▲ 和 ▼ 用来上升和下降，“投下”用来投下气球，“水”或“颜料”用来更换气球里的东西，“喇叭”用来按喇叭，“步行”用来离开飞机",
      },
      errand: {
        gesture: "“任务”按钮",
        effect: "接受新任务；3 秒内点两次“停止”会停止正在进行的任务；在比赛起点它变成“比赛”",
      },
      door: {
        gesture: "“门”按钮",
        effect: "面对房门时：进去或出去；它出现在“野餐”的位置",
      },
      feed: {
        gesture: "“喂食”按钮",
        effect: "在运动场：给乌鸦扔花生；它出现在“弹跳杆”的位置",
      },
      minimap: { gesture: "“地图”按钮", effect: "显示或隐藏你周围街道的地图" },
      map: {
        gesture: "点地图",
        effect: "打开带路线的大地图；可以拖动和缩放，点一个地方来设定目标",
      },
      settings: {
        gesture: "⚙ 按钮",
        effect: `视角灵敏度、按钮不透明度、声音和振动；“车辆”用来选择车辆和颜色；“游戏选项”用来打开选项：${options}`,
      },
      help: {
        gesture: "? 按钮",
        effect:
          "显示或隐藏这个帮助；其中“关于”显示游戏的作者，“地图”打开大地图，“车辆”选择车辆，“选项”打开选项，“新内容”列出所有版本",
      },
    },
    quality: {
      low: "平面的天空和较简单的光线，适合较慢的设备；浏览器会记住这个选择",
      high: "立体的天空、天空光和地面细节；浏览器会记住这个选择；没有选择时，电脑用 high，手机用 low",
    },
    next: {
      repair: "修车：3 秒内从 0 到 100%",
      chute: "操控降落伞",
    },
  },
  about: {
    title: "关于",
    who: "谁制作了这个游戏",
    maker: "作者：",
    mail: "邮箱：",
    project: "项目：",
    version: "版本：",
    licence: "许可：",
    corrections: "发现用词有误？请在项目页面告诉我们。",
    libraries: "程序库",
    tools: "制作工具",
  },
  news: {
    title: "新内容",
    unreleased: "尚未发布",
    older: "更早的版本只有英文说明。",
    time: ({ day, month, year, clock, zone }) => `${year}年${month}月${day}日 ${clock} ${zone}`,
  },
  sources: { title: "来源和许可" },
  options: {
    title: "选项",
    carDamage: {
      label: "车辆损坏",
      note: "关闭后，撞车不再损坏你的车。已有的损坏会保留，直到你修好它。",
    },
    policeChases: {
      label: "警察追捕",
      note: ({ hits, seconds }) =>
        `${num(seconds)} 秒内撞到汽车、标志牌、路灯或红绿灯 ${num(hits)} 次，警察就会开始追捕。关闭后不再有追捕，正在进行的也会结束。`,
    },
    arrestScene: {
      label: "逮捕场面",
      note: ({ seconds }) =>
        `被抓住后，警察会下车，像动画片里那样揍你一顿。关闭后，你只会被扣住 ${num(seconds)} 秒。`,
    },
    mapTurns: {
      label: "地图随我转动",
      note: "小地图的上方是你前进的方向。关闭后，上方始终是北。",
    },
    speedometer: {
      label: "速度表",
      note: "驾驶或飞行时显示的表盘。关闭后，速度显示在上方的文字里。",
    },
    smoothPicture: {
      label: "流畅画面",
      note: "显卡较慢时，移动中的画面会降低清晰度。站着不动时，画面始终清晰。关闭后，画面一直保持清晰。",
    },
    textSize: "文字大小",
    size: {
      tooLarge: ({ choice, shown }) =>
        `这个窗口放不下 ${num(choice)}% 的文字。现在显示 ${num(shown)}%，这是这里能放下的最大值。`,
      automatic: ({ shown }) => `自动模式为这个窗口选择了 ${num(shown)}%。`,
      automaticLimited: ({ shown, largest }) =>
        `自动模式为这个窗口选择了 ${num(shown)}%。这里最大能放下 ${num(largest)}%。`,
      chosen: ({ shown }) => `文字以 ${num(shown)}% 显示。`,
      chosenLimited: ({ shown, largest }) =>
        `文字以 ${num(shown)}% 显示。这里最大能放下 ${num(largest)}%。`,
    },
    fpsBox: "显示技术信息",
    details: ({ version }) =>
      `在右上角显示每秒帧数和最近 10 秒的曲线，并显示游戏的标题。窗口较窄或较矮时，帧数以小字显示。窗口较矮或使用触屏时，不显示标题。当前版本是 ${version}。`,
    choices: { auto: "自动", off: "关闭", small: "小", large: "大", day: "白天", night: "夜晚" },
    percent: ({ percent }) => `${num(percent)}%`,
    time: "时间",
    timeFailed: "夜晚未能载入，所以仍是白天。请检查网络，然后重新选择。",
    language: "语言",
    languageFailed: "语言未能载入。请检查网络，然后重新选择。",
  },
  paint: {
    title: "给车喷漆",
    colour: "颜色",
    colours: {
      red: "红色",
      yellow: "黄色",
      orange: "橙色",
      green: "绿色",
      turquoise: "青绿色",
      blue: "蓝色",
      violet: "紫色",
      white: "白色",
      silver: "银色",
      black: "黑色",
    },
    decal: "图案",
    decals: { none: "无", stripes: "条纹", hearts: "爱心", number: "7 号" },
  },
  vehicles: {
    title: "车辆",
    legend: "车辆",
    names: {
      hatchback: "红色汽车",
      buggy: "沙滩车",
      tank: "坦克",
      bus: "校车",
      bicycle: "儿童自行车",
    },
    drives: {
      hatchback: "在街上很快，在草地上抓地力只有一半。",
      buggy: "在街上较慢，但在草地、陡坡和路沿上很灵活。",
      tank: "又慢又重；可以原地转向，除了房屋什么都能碾过。",
      bus: "又长又慢，有 12 个座位；转弯时要绕大一点。",
      bicycle: "小巧安静，带车铃；能穿过树篱，但撞不开栅栏。",
    },
    problems: {
      wreck: "请等残骸烧完，再重新选择。",
      moving: "请先停车，再重新选择。",
      police: "现在不行：警察正扣着你。等他们离开后再选择。",
      impounded: "你的车被扣押了。请稍后再选择。",
    },
    noRoom: {
      hatchback: "这里放不下红色汽车。请到空旷的地方再选择。",
      buggy: "这里放不下沙滩车。请到空旷的地方再选择。",
      tank: "这里放不下坦克。请到空旷的地方再选择。",
      bus: "这里放不下校车。请到空旷的地方再选择。",
      bicycle: "这里放不下儿童自行车。请到空旷的地方再选择。",
    },
    loading: {
      buggy: "沙滩车马上就到…",
      tank: "坦克马上就到…",
      bus: "校车马上就到…",
      bicycle: "自行车马上就到…",
    },
    notLoaded: {
      buggy: "沙滩车未能载入。请检查网络，然后重新选择。",
      tank: "坦克未能载入。请检查网络，然后重新选择。",
      bus: "校车未能载入。请检查网络，然后重新选择。",
      bicycle: "自行车未能载入。请检查网络，然后重新选择。",
    },
  },
  police: {
    title: "警察追捕",
    heads: ["警察追捕", "规则"],
    note: "按 O 并关闭“警察追捕”，就不会再有追捕；关闭“逮捕场面”，警察只会把你扣住。",
    start: {
      when: "追捕开始",
      rule: ({ hits, seconds }) =>
        `${num(seconds)} 秒内撞到汽车、标志牌、路灯或红绿灯 ${num(hits)} 次，或者收到超速罚单`,
    },
    cars: {
      when: "警车",
      rule: ({ first, later, more, most }) =>
        `马上来 ${num(first)} 辆，${spaced(later.map((after) => num(after)))} 秒后各增加 1 辆；每撞一辆警车再来 ${num(more)} 辆，最多 ${num(most)} 辆`,
    },
    caught: {
      when: "被抓住",
      rule: ({ metres, kmh, seconds }) =>
        `警察在你 ${num(metres)} m 以内，而且你的速度连续 ${num(seconds)} 秒低于 ${num(kmh)} km/h；或者你在警察附近下车`,
    },
    tank: {
      when: "在坦克里",
      rule: "停着不动，就会有一名警察跑过来把你拉出来",
    },
    airplane: {
      when: "在飞机上",
      rule: "警察会跟着你，但抓不到你；逃脱的方法和在地面上一样",
    },
    held: {
      when: "被抓住以后",
      rule: ({ most, hold }) =>
        `警察会下车，像动画片里那样揍你一顿，最多 ${num(most)} 秒；关闭逮捕场面后，你会被扣住 ${num(hold)} 秒`,
    },
    escape: {
      when: "成功逃脱",
      rule: ({ metres, seconds, minutes }) =>
        `离所有警察超过 ${num(metres)} m 并保持 ${num(seconds)} 秒，或者从追捕开始或最后一次撞到警车算起过了 ${num(minutes)} 分钟`,
    },
  },
  twoPlayers: {
    legend: "双人",
    open: "双人城市赛",
    note: "红方和蓝方共用一个键盘，在分屏画面里比赛。页面会为此重新载入。",
  },
  keys: {
    title: "自定义按键",
    legend: "按键",
    open: "更改按键",
    failed: "按键页面未能载入。请检查网络，然后重新打开。",
    how: "选择一个动作，然后按下它的新按键。按 Esc 保留原来的按键，按 Delete 恢复标准按键。",
    set: "按键属于",
    sets: { alone: "单人", red: "红方", blue: "蓝方" },
    race: "用于两人共用一个键盘的比赛。每个按键只属于一名玩家的一个动作。",
    press: "请按一个键",
    none: "没有按键",
    waiting: ({ action }) => `请按下“${action}”的新按键。按 Esc 保留原来的。`,
    done: ({ action, keys }) => `${action}：${keys}。`,
    browser: "浏览器或系统需要这个按键。请换一个。",
    fixed: ({ key, action }) => `${key} 始终用于“${action}”。请换一个按键。`,
    taken: ({ key, actions }) => `${key} 已用于：${actions}。要交换按键吗？`,
    blocked: ({ key, actions, others }) =>
      `${key} 已用于：${actions}。无法交换，因为原来的按键还用于：${others}。请换一个按键。`,
    swap: "交换按键",
    leave: "保持不变",
    notKept: "浏览器不会保存你的按键。它们在你关闭页面之前有效。",
    reset: ({ action }) => `“${action}”的标准按键`,
    resetSet: "恢复这一组",
    resetAll: "全部恢复标准按键",
    standard: "已恢复标准按键。",
    always: "这些按键不会改变",
    arrows: { up: "上箭头", down: "下箭头", left: "左箭头", right: "右箭头" },
    actions: {
      ...{ forward: "向前", back: "向后", left: "向左", right: "向右" },
      call: "叫车（短按）",
      run: "跑步",
      boost: "加速",
      faster: "加快飞行",
      lookBack: "向后看",
      jump: "弹跳杆大跳",
      handbrake: "手刹",
      climb: "上升",
      repair: "修车",
      honk: "喇叭",
      fire: "坦克发射",
      drop: "投下气球",
      load: "气球里装水或颜料",
      enter: "上车和下车",
      pogo: "弹跳杆",
      picnic: "野餐",
      use: "任务、门和比赛",
      paint: "给车喷漆",
      sink: "下降",
      fly: "起飞和降落",
      giveUp: "放弃",
      vehicles: "车辆",
      sound: "声音",
      map: "大地图",
      help: "帮助",
      about: "关于",
      options: "选项",
      news: "新内容",
      minimap: "小地图",
      close: "关闭",
      pause: "暂停",
    },
  },
  quiz: {
    title: "警察有个问题",
    lines: [
      "今天不罚款，只考数学！",
      "答对了，我就当没见过你。",
      "计算器请留在手套箱里！",
      "吸气，呼气，做乘法。",
      "我同事赌一个碱水结，说你会做。",
      "可以数手指，脚趾也行。",
      "你开车像火箭，算数也这么快吗？",
      "这道题我奶奶睡着了都会。",
    ],
    how: ({ a, b }) => `${num(a)} × ${num(b)} 等于多少？`,
    answer: "回答",
    erase: "删除最后一位数字",
    again: "请输入一个数字。",
    right: "答对了！真棒。小心驾驶！",
    wrong: ({ a, b, result, seconds }) =>
      `不对：${num(a)} × ${num(b)} = ${num(result)}。你要步行从起点重新开始，你的车会被扣押 ${num(seconds)} 秒。`,
  },
};
