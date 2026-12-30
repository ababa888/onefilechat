/*!
 * One File Chat — Emoji Picker feature module (standalone, zero dependencies)
 * ----------------------------------------------------------------------------
 * 独立表情选择器：只做纯前端闭环，不改变任何既有协议 / Trystero action /
 * 消息结构（依旧是 { n, t, ts } 纯文本消息，表情就是 Unicode 字符）。
 *
 * 挂载方式：
 *   - 在 index.html 中加载 emoji-picker.css + emoji-picker.js（仅两行接线）。
 *   - 运行时自动在 #bar 的 Send 按钮前插入一个表情按钮（#ep-toggle），
 *     面板（#ep-panel）插在 #chat 之后，fixed 定位悬停在输入栏上方。
 *   - 点击表情：在 #msg 光标位置插入 Unicode 表情，并派发 input 事件，
 *     复用宿主已有的自动增高 / 发送逻辑（不覆盖、不拦截宿主事件）。
 *
 * 单独开关（任何一项即可关闭）：
 *   1. localStorage.setItem('chat_feature_emoji_picker', '0')
 *   2. 移除 index.html 中带 [emoji-picker] 标记的两行接线
 *   3. 在脚本之前设置 window.ChatEmojiPickerConfig = { enabled: false }
 *   4. <html data-emoji-picker="off">
 *   5. 运行时：window.ChatEmojiPicker.disable()
 *
 * 公开 API（window.ChatEmojiPicker）：
 *   enable() / disable() / isEnabled() / isOpen()
 *   open() / close() / toggle() / insert(emoji)
 *   categories() -> [{ id, label, count }]
 *   on(event, fn) / off(event, fn)   事件：open / close / insert
 *
 * 所有样式类名均使用 ep- 前缀；颜色全部取自宿主的 CSS 变量
 * （--panel-strong / --text / --border / --accent ...），自动适配明暗主题、
 * 房间主题与 Personalization 模板。
 */
(function () {
  'use strict';

  if (window.ChatEmojiPicker && window.ChatEmojiPicker.version) return;

  var VERSION = '1.0.0';
  var FLAG_KEY = 'chat_feature_emoji_picker';
  var RECENT_KEY = 'chat_emoji_recent_v1';
  var CATEGORY_KEY = 'chat_emoji_category_v1';
  var RECENT_MAX = 24;

  // ---------------------------------------------------------------------------
  // Emoji 数据：原生 Unicode，无外部资源 / 无第三方代码。
  // 格式：[表情, '中文关键词 英文关键词 ...']（关键词用于搜索与提示）
  // ---------------------------------------------------------------------------
  const CATEGORIES = [
    {
      id: 'smileys', label: '笑脸', en: 'Smileys & Emotion', icon: '😀',
      items: [
        ['😀', '笑脸 开心 大笑 grin smiling happy'],
        ['😃', '大笑 笑 开心 smiley happy'],
        ['😄', '眯眼笑 开心 微笑 smile laughing'],
        ['😁', '露齿笑 咧嘴 grin beaming'],
        ['😆', '大笑 爆笑 laughing squint'],
        ['😅', '汗 苦笑 尴尬 sweat smile'],
        ['🤣', '笑翻 笑死 滚地 rofl laughing'],
        ['😂', '笑哭 笑哭的 joy tears'],
        ['🙂', '微笑 轻轻笑 slight smile'],
        ['🙃', '倒脸 反着笑 upside down'],
        ['😉', '眨眼 使眼色 wink'],
        ['😊', '害羞 微笑 blush happy'],
        ['😇', '天使 纯洁 innocent halo'],
        ['🥰', '喜欢 花痴 爱心眼 love'],
        ['😍', '爱慕 色 心动 heart eyes'],
        ['🤩', '星星眼 崇拜 惊艳 star struck'],
        ['😘', '飞吻 亲亲 kiss'],
        ['😗', '亲亲 嘟嘴 kissing'],
        ['😚', '闭眼亲亲 kissing'],
        ['😙', '微笑亲亲 kissing'],
        ['😋', '好吃 舔嘴 美味 yum'],
        ['😛', '吐舌 调皮 tongue'],
        ['😜', '眨眼吐舌 调皮 wink tongue'],
        ['🤪', '搞怪 疯狂 鬼脸 zany'],
        ['😝', '眯眼吐舌 吐槽 squint tongue'],
        ['🤑', '钱 财迷 money mouth'],
        ['🤗', '抱抱 拥抱 hug'],
        ['🤭', '偷笑 捂嘴 giggle'],
        ['🤫', '嘘 安静 保密 shush'],
        ['🤔', '思考 想一想 thinking'],
        ['🤐', '闭嘴 拉链嘴 zipper'],
        ['🤨', '挑眉 怀疑 raised eyebrow'],
        ['😐', '无语 平静 neutral'],
        ['😑', '无语 面无表情 expressionless'],
        ['😶', '沉默 没有嘴 no mouth'],
        ['😏', '坏笑 得意 smirk'],
        ['😒', '不爽 无奈 unamused'],
        ['🙄', '翻白眼 无语 eye roll'],
        ['😬', '尴尬 龇牙 grimace'],
        ['🤥', '说谎 长鼻子 lying'],
        ['😌', '释然 松口气 relieved'],
        ['😔', '失落 难过 pensive'],
        ['😪', '困 想睡 sleepy'],
        ['🤤', '流口水 馋 drool'],
        ['😴', '睡觉 睡 zzz sleeping'],
        ['😷', '口罩 生病 mask'],
        ['🤒', '发烧 体温计 thermometer'],
        ['🤕', '受伤 绷带 bandage'],
        ['🤢', '恶心 想吐 nauseated'],
        ['🤮', '吐 呕吐 vomiting'],
        ['🤧', '打喷嚏 感冒 sneeze'],
        ['🥵', '热 中暑 hot'],
        ['🥶', '冷 冻僵 cold'],
        ['🥴', '晕 醉 woozy'],
        ['😵', '晕头转向 昏 dizzy'],
        ['🤯', '爆炸 震惊 mind blown'],
        ['🥳', '庆祝 派对 开香槟 party'],
        ['😎', '酷 墨镜 自信 sunglasses'],
        ['🤓', '书呆子 眼镜 nerd'],
        ['🧐', '单边眼镜 考察 monocle'],
        ['😕', '困惑 不解 confused'],
        ['😟', '担心 忧虑 worried'],
        ['🙁', '有点难过 皱眉 slight frown'],
        ['😮', '惊讶 张嘴 open mouth'],
        ['😯', '吃惊 愣住 hushed'],
        ['😲', '震惊 吃惊 astonished'],
        ['😳', '脸红 尴尬 flushed'],
        ['🥺', '可怜 求求 水汪汪 pleading'],
        ['😢', '哭 流泪 cry'],
        ['😭', '大哭 痛哭 sob'],
        ['😱', '惊恐 尖叫 scream'],
        ['😖', '抓狂 纠结 confounded'],
        ['😣', '纠结 忍耐 persevere'],
        ['😞', '失望 沮丧 disappointed'],
        ['😤', '生气 哼 triumph'],
        ['😡', '愤怒 生气 rage'],
        ['😠', '生气 恼怒 angry'],
        ['🤬', '骂 生气 cursing'],
        ['😈', '恶魔笑 坏笑 smiling imp'],
        ['👿', '恶魔 小恶魔 imp'],
        ['💀', '骷髅 死 skull'],
        ['💩', '便便 屎 poop'],
        ['🤡', '小丑 丑角 clown'],
        ['👻', '幽灵 鬼 ghost'],
        ['👽', '外星人 飞碟 alien'],
        ['🤖', '机器人 自动 robot'],
        ['❤️', '红心 爱心 喜欢 heart'],
        ['🧡', '橙心 爱心 orange heart'],
        ['💛', '黄心 爱心 yellow heart'],
        ['💚', '绿心 爱心 green heart'],
        ['💙', '蓝心 爱心 blue heart'],
        ['💜', '紫心 爱心 purple heart'],
        ['🖤', '黑心 爱心 black heart'],
        ['🤍', '白心 爱心 white heart'],
        ['💔', '心碎 难过 broken heart'],
        ['💕', '两颗心 喜欢 two hearts'],
        ['💖', '闪亮心 喜欢 sparkling heart'],
        ['💯', '满分 一百 100']
      ]
    },
    {
      id: 'people', label: '手势', en: 'People & Gestures', icon: '👍',
      items: [
        ['👍', '赞 点赞 好 顶 thumbs up'],
        ['👎', '踩 差评 不行 thumbs down'],
        ['👌', '没问题 好的 可以 ok'],
        ['✌️', '耶 胜利 剪刀手 victory peace'],
        ['🤞', '好运 祈祷 交叉手指 crossed fingers'],
        ['🤟', '爱你 摇滚手势 love you'],
        ['🤘', '摇滚 金属 rock on'],
        ['🤙', '打电话 六 call me'],
        ['👈', '左指 往左 point left'],
        ['👉', '右指 往右 point right'],
        ['👆', '上指 往上 point up'],
        ['👇', '下指 往下 point down'],
        ['☝️', '一指 食指 up'],
        ['✋', '举手 停 手掌 raised hand'],
        ['🤚', '手背 举手 back of hand'],
        ['🖐️', '张开手 五 手掌 hand'],
        ['🖖', '瓦肯 星际 举手 vulcan'],
        ['👋', '挥手 嗨 再见 wave'],
        ['🤝', '握手 合作 成交 handshake'],
        ['🙏', '拜托 谢谢 合十 祈祷 pray'],
        ['✍️', '写字 签名 writing'],
        ['💅', '美甲 涂指甲 nail care'],
        ['💪', '肌肉 加油 强壮 muscle'],
        ['🦾', '机械臂 力量 bionic arm'],
        ['👏', '鼓掌 拍手 clap'],
        ['🙌', '欢呼 举手 太好了 raised hands'],
        ['👐', '张开双手 拥抱 open hands'],
        ['🤲', '双手 捧 palms up'],
        ['🫶', '比心 爱心手势 heart hands'],
        ['🤷', '耸肩 不知道 shrug'],
        ['🤦', '扶额 无语 facepalm'],
        ['🙅', '不行 禁止 拒绝 no'],
        ['🙆', '可以 没问题 ok gesture'],
        ['💁', '服务 摊手 信息 tipping hand'],
        ['🙋', '举手 提问 raising hand'],
        ['🧏', '听障 倾听 deaf'],
        ['🫡', '敬礼 收到 salute'],
        ['👀', '眼睛 看 围观 eyes'],
        ['👁️', '眼睛 单眼 eye'],
        ['👄', '嘴 嘴唇 mouth'],
        ['👃', '鼻子 nose'],
        ['👂', '耳朵 听 ear'],
        ['🧠', '大脑 聪明 头脑 brain'],
        ['🦵', '腿 踢 leg'],
        ['🦶', '脚 跺脚 foot']
      ]
    },
    {
      id: 'animals', label: '自然', en: 'Animals & Nature', icon: '🐱',
      items: [
        ['🐶', '狗 小狗 狗狗 dog'],
        ['🐱', '猫 小猫 猫咪 cat'],
        ['🐭', '老鼠 耗子 mouse'],
        ['🐹', '仓鼠 hamster'],
        ['🐰', '兔子 兔 rabbit'],
        ['🦊', '狐狸 fox'],
        ['🐻', '熊 小熊 bear'],
        ['🐼', '熊猫 国宝 panda'],
        ['🐨', '考拉 树袋熊 koala'],
        ['🐯', '老虎 虎 tiger'],
        ['🦁', '狮子 狮 lion'],
        ['🐮', '牛 奶牛 cow'],
        ['🐷', '猪 小猪 pig'],
        ['🐸', '青蛙 蛙 frog'],
        ['🐵', '猴子 猴 monkey'],
        ['🙈', '捂眼 害羞 不敢看 see no evil'],
        ['🙉', '捂耳 不听 hear no evil'],
        ['🙊', '捂嘴 不说 speak no evil'],
        ['🐔', '鸡 公鸡 chicken'],
        ['🐧', '企鹅 penguin'],
        ['🐦', '鸟 小鸟 bird'],
        ['🐤', '小鸡 雏鸟 chick'],
        ['🦆', '鸭子 鸭 duck'],
        ['🦉', '猫头鹰 头鹰 owl'],
        ['🦄', '独角兽 彩虹独角兽 unicorn'],
        ['🐝', '蜜蜂 蜂 bee'],
        ['🦋', '蝴蝶 蝶 butterfly'],
        ['🐌', '蜗牛 snail'],
        ['🐞', '瓢虫 甲虫 ladybug'],
        ['🐢', '乌龟 龟 turtle'],
        ['🐍', '蛇 snake'],
        ['🐙', '章鱼 octopus'],
        ['🦑', '鱿鱼 squid'],
        ['🦀', '螃蟹 蟹 crab'],
        ['🐠', '鱼 热带鱼 fish'],
        ['🐬', '海豚 dolphin'],
        ['🐳', '鲸鱼 喷水鲸 whale'],
        ['🦈', '鲨鱼 shark'],
        ['🐊', '鳄鱼 鳄鱼 crocodile'],
        ['🐘', '大象 象 elephant'],
        ['🦒', '长颈鹿 giraffe'],
        ['🌵', '仙人掌 沙漠 cactus'],
        ['🎄', '圣诞树 圣诞 christmas tree'],
        ['🌲', '松树 常青树 evergreen'],
        ['🌳', '树 大树 tree'],
        ['🌴', '棕榈树 椰子树 palm tree'],
        ['🌱', '幼苗 发芽 成长 seedling'],
        ['🌿', '草 叶子 香草 herb'],
        ['🍀', '四叶草 幸运 clover luck'],
        ['🍁', '枫叶 秋天 maple leaf'],
        ['🌸', '樱花 花 cherry blossom'],
        ['🌹', '玫瑰 花 rose'],
        ['🌻', '向日葵 花 sunflower'],
        ['🌷', '郁金香 花 tulip'],
        ['🌈', '彩虹 彩红 rainbow'],
        ['☀️', '太阳 晴天 sun'],
        ['🌙', '月亮 夜晚 moon'],
        ['⭐', '星星 星 star'],
        ['✨', '闪亮 星光 闪耀 sparkles'],
        ['⚡', '闪电 电 快 zap'],
        ['🔥', '火 热门 燃烧 fire'],
        ['❄️', '雪花 冷 冰 snowflake'],
        ['💧', '水滴 汗 droplet'],
        ['🌊', '海浪 海 浪 ocean'],
        ['🌍', '地球 世界 earth'],
        ['☁️', '云 多云 cloud'],
        ['🌧️', '下雨 雨 rain'],
        ['⛈️', '雷雨 打雷 storm'],
        ['🌪️', '龙卷风 台风 tornado'],
        ['🌞', '太阳脸 晴天 sun face'],
        ['🌝', '满月脸 月亮 moon face']
      ]
    },
    {
      id: 'food', label: '美食', en: 'Food & Drink', icon: '🍔',
      items: [
        ['🍎', '苹果 apple'],
        ['🍊', '橘子 橙子 orange'],
        ['🍋', '柠檬 lemon'],
        ['🍌', '香蕉 banana'],
        ['🍉', '西瓜 watermelon'],
        ['🍇', '葡萄 grapes'],
        ['🍓', '草莓 strawberry'],
        ['🫐', '蓝莓 blueberries'],
        ['🍒', '樱桃 cherries'],
        ['🍑', '桃子 peach'],
        ['🥭', '芒果 mango'],
        ['🍍', '菠萝 凤梨 pineapple'],
        ['🥥', '椰子 coconut'],
        ['🥝', '猕猴桃 奇异果 kiwi'],
        ['🍅', '番茄 西红柿 tomato'],
        ['🥑', '牛油果 avocado'],
        ['🥦', '西兰花 蔬菜 broccoli'],
        ['🥕', '胡萝卜 萝卜 carrot'],
        ['🌽', '玉米 corn'],
        ['🥔', '土豆 马铃薯 potato'],
        ['🍞', '面包 bread'],
        ['🥐', '牛角包 可颂 croissant'],
        ['🧀', '奶酪 芝士 cheese'],
        ['🍳', '煎蛋 蛋 egg'],
        ['🥓', '培根 bacon'],
        ['🍔', '汉堡 汉堡包 burger'],
        ['🍟', '薯条 fries'],
        ['🍕', '披萨 比萨 pizza'],
        ['🌭', '热狗 hotdog'],
        ['🌮', '塔可 墨西哥卷 taco'],
        ['🍜', '面条 拉面 汤面 noodles'],
        ['🍣', '寿司 sushi'],
        ['🍚', '米饭 rice'],
        ['🍙', '饭团 rice ball'],
        ['🍦', '冰淇淋 甜筒 icecream'],
        ['🍰', '蛋糕 甜点 cake'],
        ['🍩', '甜甜圈 donut'],
        ['🍪', '饼干 cookie'],
        ['🍫', '巧克力 chocolate'],
        ['🍬', '糖果 糖 candy'],
        ['🍿', '爆米花 电影 popcorn'],
        ['☕', '咖啡 热饮 coffee'],
        ['🍵', '茶 绿茶 tea'],
        ['🧋', '奶茶 珍珠奶茶 bubble tea'],
        ['🥤', '饮料 可乐 soda'],
        ['🍺', '啤酒 beer'],
        ['🍻', '干杯 啤酒 cheers'],
        ['🥂', '干杯 香槟 clink'],
        ['🍷', '红酒 葡萄酒 wine'],
        ['🍸', '鸡尾酒 cocktail']
      ]
    },
    {
      id: 'activities', label: '活动', en: 'Activities & Places', icon: '🎉',
      items: [
        ['⚽', '足球 踢球 soccer'],
        ['🏀', '篮球 basketball'],
        ['🏈', '橄榄球 football'],
        ['⚾', '棒球 baseball'],
        ['🎾', '网球 tennis'],
        ['🏐', '排球 volleyball'],
        ['🎱', '台球 桌球 billiards'],
        ['🏓', '乒乓球 ping pong'],
        ['🥊', '拳击 boxing'],
        ['🎯', '靶心 目标 命中 dart'],
        ['🎮', '游戏 手柄 video game'],
        ['🕹️', '摇杆 游戏 joystick'],
        ['🎲', '骰子 色子 dice'],
        ['🧩', '拼图 puzzle'],
        ['🎨', '调色板 艺术 画画 art'],
        ['🎬', '电影 场记 clapper'],
        ['🎤', '麦克风 唱歌 microphone'],
        ['🎧', '耳机 音乐 headphones'],
        ['🎵', '音乐 音符 music'],
        ['🎉', '庆祝 撒花 彩带 tada'],
        ['🎊', '彩球 庆祝 confetti'],
        ['🎁', '礼物 礼盒 gift'],
        ['🏆', '奖杯 冠军 trophy'],
        ['🥇', '金牌 第一 medal'],
        ['🏅', '奖牌 勋章 medal'],
        ['🎂', '生日 生日蛋糕 birthday'],
        ['🎈', '气球 balloon'],
        ['🎃', '南瓜灯 万圣节 pumpkin'],
        ['🎆', '烟花 烟火 fireworks'],
        ['✈️', '飞机 旅行 airplane'],
        ['🚀', '火箭 发射 rocket'],
        ['🚗', '汽车 车 car'],
        ['🚕', '出租车 的士 taxi'],
        ['🚌', '公交车 巴士 bus'],
        ['🚲', '自行车 单车 bike'],
        ['🛵', '摩托车 电动车 scooter'],
        ['🏠', '家 房子 house'],
        ['🏢', '办公楼 写字楼 office'],
        ['🏫', '学校 school'],
        ['🏥', '医院 hospital'],
        ['🏖️', '海滩 度假 沙滩 beach'],
        ['🏔️', '山 雪山 mountain'],
        ['🌋', '火山 volcano'],
        ['🏰', '城堡 castle'],
        ['🎡', '摩天轮 ferris wheel'],
        ['🎢', '过山车 roller coaster']
      ]
    },
    {
      id: 'objects', label: '物品', en: 'Objects', icon: '💡',
      items: [
        ['💡', '灯泡 注意 想法 点子 bulb idea'],
        ['📱', '手机 phone'],
        ['💻', '电脑 笔记本 laptop'],
        ['⌨️', '键盘 keyboard'],
        ['🖥️', '显示器 台式电脑 desktop'],
        ['🖨️', '打印机 printer'],
        ['📷', '相机 拍照 camera'],
        ['📹', '摄像机 视频 video camera'],
        ['🎥', '摄影机 电影 movie camera'],
        ['🔋', '电池 battery'],
        ['🔌', '插头 充电 电 plug'],
        ['🔍', '搜索 放大镜 查找 magnifier'],
        ['💎', '钻石 宝石 gem'],
        ['💰', '钱 钱袋 发财 money bag'],
        ['💸', '花钱 钞票 money'],
        ['💳', '信用卡 银行卡 credit card'],
        ['📦', '包裹 快递 箱子 package'],
        ['📝', '笔记 记录 备忘 memo'],
        ['📌', '图钉 置顶 pushpin'],
        ['📎', '回形针 附件 paperclip'],
        ['📅', '日历 日期 calendar'],
        ['⏰', '闹钟 时间 alarm clock'],
        ['⏳', '沙漏 等待 hourglass'],
        ['⌛', '沙漏 时间到 hourglass done'],
        ['🔔', '铃铛 提醒 通知 bell'],
        ['🔒', '锁 安全 上锁 lock'],
        ['🔓', '解锁 开锁 unlock'],
        ['🔑', '钥匙 key'],
        ['🛡️', '盾牌 保护 安全 shield'],
        ['🔧', '扳手 维修 工具 wrench'],
        ['🔨', '锤子 工具 hammer'],
        ['⚙️', '齿轮 设置 gear'],
        ['🧪', '实验 测试 试管 test tube'],
        ['🔬', '显微镜 科学 microscope'],
        ['🔭', '望远镜 telescope'],
        ['📡', '卫星 信号 天线 satellite'],
        ['🩹', '创可贴 伤口 bandage'],
        ['💊', '药 药丸 pill'],
        ['📖', '书 阅读 打开的书 book'],
        ['📚', '书 书本 学习 books'],
        ['✏️', '铅笔 写字 pencil'],
        ['🖊️', '笔 签字 pen'],
        ['🖌️', '画笔 刷子 paintbrush'],
        ['📢', '喇叭 公告 通知 megaphone'],
        ['🔗', '链接 连接 link'],
        ['🧲', '磁铁 吸引 magnet']
      ]
    },
    {
      id: 'symbols', label: '符号', en: 'Symbols & Flags', icon: '✅',
      items: [
        ['✅', '对勾 完成 正确 好 check'],
        ['❌', '错 叉 不行 错误 x'],
        ['✔️', '勾 对 正确 check mark'],
        ['⚠️', '警告 注意 小心 warning'],
        ['❓', '问号 问题 question'],
        ['❗', '感叹号 重要 注意 exclamation'],
        ['💯', '满分 一百 100'],
        ['➕', '加 加号 plus'],
        ['➖', '减 减号 minus'],
        ['🔴', '红圆 红点 red circle'],
        ['🟠', '橙圆 橙点 orange circle'],
        ['🟡', '黄圆 黄点 yellow circle'],
        ['🟢', '绿圆 绿点 green circle'],
        ['🔵', '蓝圆 蓝点 blue circle'],
        ['🟣', '紫圆 紫点 purple circle'],
        ['⚫', '黑圆 黑点 black circle'],
        ['⚪', '白圆 白点 white circle'],
        ['💤', '睡觉 zzz 困'],
        ['💢', '生气 怒气 青筋 anger'],
        ['💥', '碰撞 爆炸 冲击 boom'],
        ['💫', '眩晕 星星 dizzy'],
        ['💬', '对话 气泡 消息 speech bubble'],
        ['💭', '思考 气泡 thought'],
        ['👑', '皇冠 王冠 冠军 crown'],
        ['🎵', '音符 音乐 music'],
        ['🔔', '铃铛 通知 bell'],
        ['🚫', '禁止 不行 禁止符号 no entry'],
        ['⛔', '禁止通行 禁止 no entry sign'],
        ['♻️', '回收 环保 recycle'],
        ['🔰', '新手 初学者 beginner'],
        ['🏁', '终点旗 格子旗 完成 finish flag'],
        ['🚩', '红旗 旗帜 red flag'],
        ['🏴☠️', '海盗旗 骷髅旗 pirate flag'],
        ['🏳️‍🌈', '彩虹旗 骄傲 rainbow flag'],
        ['🔒', '锁定 安全 lock'],
        ['💡', '提示 想法 bulb']
      ]
    }
  ];

  // emoji -> keywords 索引（最近使用列表的 aria-label / title 用）
  const KEYWORDS = Object.create(null);
  CATEGORIES.forEach(function (cat) {
    cat.items.forEach(function (pair) {
      if (!KEYWORDS[pair[0]]) KEYWORDS[pair[0]] = pair[1] || '';
    });
  });

  // ---------------------------------------------------------------------------
  // 状态与存储
  // ---------------------------------------------------------------------------
  const state = {
    mounted: false,
    open: false,
    activeTab: 'recent',
    query: '',
    activeIndex: 0,
    recent: [],
    recentLoaded: false,
    buttons: []
  };

  let toggleBtn = null;
  let panel = null;
  let searchInput = null;
  let tabsEl = null;
  let bodyEl = null;
  let gridEl = null;
  let statusEl = null;

  const listeners = { open: new Set(), close: new Set(), insert: new Set() };

  function emit(type, detail) {
    const set = listeners[type];
    if (!set) return;
    set.forEach(function (fn) {
      try { fn(detail); } catch (e) { /* 单个订阅者出错不影响主流程 */ }
    });
  }

  function storageGet(key) {
    try { return window.localStorage.getItem(key); } catch (e) { return null; }
  }
  function storageSet(key, value) {
    try { window.localStorage.setItem(key, value); } catch (e) { /* 隐私模式 / 配额满时静默降级为内存态 */ }
  }

  function loadRecent() {
    try {
      const raw = storageGet(RECENT_KEY);
      if (!raw) return [];
      const arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return [];
      const out = [];
      for (let i = 0; i < arr.length && out.length < RECENT_MAX; i++) {
        const e = arr[i];
        if (typeof e === 'string' && e && e.length <= 32 && out.indexOf(e) === -1) out.push(e);
      }
      return out;
    } catch (e) { return []; }
  }
  function ensureRecentLoaded() {
    if (state.recentLoaded) return;
    state.recent = loadRecent();
    state.recentLoaded = true;
  }
  function saveRecent() {
    storageSet(RECENT_KEY, JSON.stringify(state.recent.slice(0, RECENT_MAX)));
  }
  function addRecent(emoji) {
    ensureRecentLoaded();
    state.recent = [emoji].concat(state.recent.filter(function (e) { return e !== emoji; })).slice(0, RECENT_MAX);
    saveRecent();
    if (state.open && state.activeTab === 'recent' && !state.query.trim()) renderGrid(true);
  }

  function loadCategory() {
    const saved = storageGet(CATEGORY_KEY);
    if (saved && (saved === 'recent' || CATEGORIES.some(function (c) { return c.id === saved; }))) return saved;
    return 'recent';
  }
  function saveCategory(id) {
    storageSet(CATEGORY_KEY, id);
  }

  // ---------------------------------------------------------------------------
  // 开关判断
  // ---------------------------------------------------------------------------
  function flagEnabled() {
    if (window.ChatEmojiPickerConfig && window.ChatEmojiPickerConfig.enabled === false) return false;
    if (storageGet(FLAG_KEY) === '0') return false;
    try {
      if (document.documentElement && document.documentElement.dataset.emojiPicker === 'off') return false;
    } catch (e) {}
    return true;
  }

  // ---------------------------------------------------------------------------
  // 渲染
  // ---------------------------------------------------------------------------
  function resolveItems() {
    const q = state.query.trim().toLowerCase();
    if (q) {
      const terms = q.split(/\s+/).filter(Boolean);
      const seen = Object.create(null);
      const items = [];
      for (let ci = 0; ci < CATEGORIES.length; ci++) {
        const cat = CATEGORIES[ci];
        for (let i = 0; i < cat.items.length; i++) {
          const pair = cat.items[i];
          if (seen[pair[0]]) continue;
          const hay = (pair[0] + ' ' + pair[1]).toLowerCase();
          let ok = true;
          for (let ti = 0; ti < terms.length; ti++) {
            if (hay.indexOf(terms[ti]) === -1) { ok = false; break; }
          }
          if (ok) { seen[pair[0]] = 1; items.push(pair); }
        }
      }
      return {
        items: items,
        label: '搜索结果',
        status: items.length ? '找到 ' + items.length + ' 个表情' : '没有找到匹配的表情',
        emptyText: '没有找到匹配的表情，换个关键词试试。'
      };
    }
    if (state.activeTab === 'recent') {
      const items = state.recent.map(function (e) { return [e, KEYWORDS[e] || '']; });
      return {
        items: items,
        label: '最近使用',
        status: items.length ? '最近使用 · ' + items.length + ' 个' : '最近使用',
        emptyText: '还没有最近使用的表情，点一个试试吧。'
      };
    }
    let cat = CATEGORIES[0];
    for (let i = 0; i < CATEGORIES.length; i++) {
      if (CATEGORIES[i].id === state.activeTab) { cat = CATEGORIES[i]; break; }
    }
    return {
      items: cat.items,
      label: cat.label,
      status: cat.label + ' · ' + cat.en + ' · ' + cat.items.length,
      emptyText: ''
    };
  }

  function shortTitle(keywords) {
    if (!keywords) return '';
    return keywords.split(' ').slice(0, 3).join(' ');
  }

  function renderGrid(preserveScroll) {
    if (!bodyEl || !statusEl) return;
    const prevScroll = preserveScroll ? bodyEl.scrollTop : 0;
    const res = resolveItems();
    bodyEl.textContent = '';
    gridEl = null;
    state.buttons = [];
    state.activeIndex = 0;

    if (!res.items.length) {
      const empty = document.createElement('div');
      empty.className = 'ep-empty';
      empty.textContent = res.emptyText;
      bodyEl.appendChild(empty);
    } else {
      gridEl = document.createElement('div');
      gridEl.className = 'ep-grid';
      gridEl.setAttribute('role', 'group');
      gridEl.setAttribute('aria-label', res.label + ' 表情');
      for (let i = 0; i < res.items.length; i++) {
        const emoji = res.items[i][0];
        const keywords = res.items[i][1] || '';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ep-emoji';
        btn.textContent = emoji;
        btn.dataset.emoji = emoji;
        btn.setAttribute('aria-label', emoji + (keywords ? ' ' + keywords : ''));
        const tip = shortTitle(keywords);
        if (tip) btn.title = tip;
        btn.tabIndex = i === 0 ? 0 : -1;
        gridEl.appendChild(btn);
        state.buttons.push(btn);
      }
      bodyEl.appendChild(gridEl);
    }
    statusEl.textContent = res.status;
    bodyEl.scrollTop = prevScroll;
    // 面板高度随分类/搜索结果变化：同步重新贴底定位（不依赖 rAF，
    // 后台标签页或移动端软键盘弹出时 rAF 可能被节流）。
    if (state.open) positionPanel();
  }

  function buildTabs() {
    if (!tabsEl) return;
    tabsEl.textContent = '';
    const defs = [{ id: 'recent', label: '最近' }].concat(CATEGORIES.map(function (c) {
      return { id: c.id, label: c.label };
    }));
    defs.forEach(function (def) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ep-tab';
      b.dataset.cat = def.id;
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-label', def.label);
      b.title = def.label;
      b.textContent = def.label;
      tabsEl.appendChild(b);
    });
    syncTabs();
  }

  function syncTabs() {
    if (!tabsEl) return;
    const tabs = tabsEl.querySelectorAll('.ep-tab');
    for (let i = 0; i < tabs.length; i++) {
      const t = tabs[i];
      const selected = t.dataset.cat === state.activeTab;
      t.setAttribute('aria-selected', selected ? 'true' : 'false');
      t.tabIndex = selected ? 0 : -1;
      t.classList.toggle('ep-tab-on', selected);
    }
  }

  function setCategory(id, focusTab) {
    if (id !== 'recent' && !CATEGORIES.some(function (c) { return c.id === id; })) return;
    state.activeTab = id;
    if (state.query) {
      state.query = '';
      if (searchInput) searchInput.value = '';
    }
    saveCategory(id);
    syncTabs();
    renderGrid();
    if (focusTab && tabsEl) {
      const t = tabsEl.querySelector('.ep-tab[data-cat="' + id + '"]');
      if (t) t.focus({ preventScroll: true });
    }
  }

  function setActiveIndex(index, focus) {
    const btns = state.buttons;
    if (!btns.length) return;
    if (index < 0) index = 0;
    if (index >= btns.length) index = btns.length - 1;
    state.activeIndex = index;
    for (let i = 0; i < btns.length; i++) btns[i].tabIndex = i === index ? 0 : -1;
    if (focus) {
      const b = btns[index];
      try { b.focus({ preventScroll: true }); } catch (e) { b.focus(); }
      if (b.scrollIntoView) {
        try { b.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (e) {}
      }
    }
  }

  function gridColumns() {
    if (!gridEl) return 8;
    let tpl = '';
    try { tpl = getComputedStyle(gridEl).gridTemplateColumns || ''; } catch (e) {}
    if (!tpl || tpl === 'none') return 8;
    const n = tpl.trim().split(/\s+/).length;
    return n > 0 ? n : 8;
  }

  // ---------------------------------------------------------------------------
  // 定位（fixed 相对视口；面板挂在 body 层，不受 #chat overflow:hidden 裁剪）
  // ---------------------------------------------------------------------------
  function positionPanel() {
    if (!state.open || !panel || !toggleBtn) return;
    const bar = document.getElementById('bar');
    if (!bar) return;
    const barRect = bar.getBoundingClientRect();
    const btnRect = toggleBtn.getBoundingClientRect();
    const vw = document.documentElement.clientWidth || window.innerWidth || 0;
    const vh = window.innerHeight || document.documentElement.clientHeight || 0;
    const pw = panel.offsetWidth;
    const ph = panel.offsetHeight;
    if (!pw || !ph || !vw || !vh) return;
    const margin = 8;
    const gap = 8;
    let left = btnRect.left;
    left = Math.max(margin, Math.min(left, vw - pw - margin));
    let top = barRect.top - gap - ph;
    if (top < margin) {
      const aboveBtn = btnRect.top - gap - ph;
      top = aboveBtn >= margin ? aboveBtn : Math.min(btnRect.bottom + gap, vh - ph - margin);
      top = Math.max(margin, top);
    }
    panel.style.left = Math.round(left) + 'px';
    panel.style.top = Math.round(top) + 'px';
  }

  // ---------------------------------------------------------------------------
  // 打开 / 关闭
  // ---------------------------------------------------------------------------
  function onViewportChange() { positionPanel(); }

  function bindOpenListeners() {
    document.addEventListener('pointerdown', onDocPointerDown, true);
    document.addEventListener('keydown', onDocKeyDown, true);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', onViewportChange);
      window.visualViewport.addEventListener('scroll', onViewportChange);
    }
  }
  function unbindOpenListeners() {
    document.removeEventListener('pointerdown', onDocPointerDown, true);
    document.removeEventListener('keydown', onDocKeyDown, true);
    window.removeEventListener('resize', onViewportChange);
    window.removeEventListener('scroll', onViewportChange, true);
    if (window.visualViewport) {
      window.visualViewport.removeEventListener('resize', onViewportChange);
      window.visualViewport.removeEventListener('scroll', onViewportChange);
    }
  }

  function onDocPointerDown(e) {
    if (!state.open) return;
    const t = e.target;
    if (panel && t && panel.contains(t)) return;
    if (toggleBtn && t && toggleBtn.contains(t)) return;
    closePanel();
  }

  function onDocKeyDown(e) {
    if (!state.open) return;
    if (e.key === 'Escape') {
      e.stopPropagation();
      closePanel({ restoreFocus: true });
    }
  }

  function openPanel() {
    if (!state.mounted || state.open || !panel || !toggleBtn) return false;
    ensureRecentLoaded();
    state.open = true;
    panel.hidden = false;
    toggleBtn.setAttribute('aria-expanded', 'true');
    syncTabs();
    renderGrid();
    positionPanel();
    bindOpenListeners();
    requestAnimationFrame(positionPanel);
    emit('open');
    return true;
  }

  function closePanel(opts) {
    if (!state.open || !panel) return;
    const active = document.activeElement;
    const focusInside = !!(active && panel.contains(active));
    state.open = false;
    panel.hidden = true;
    if (toggleBtn) toggleBtn.setAttribute('aria-expanded', 'false');
    unbindOpenListeners();
    if (opts && opts.restoreFocus && focusInside && toggleBtn) {
      try { toggleBtn.focus({ preventScroll: true }); } catch (e) { toggleBtn.focus(); }
    }
    emit('close');
  }

  function onToggleClick(e) {
    if (state.open) { closePanel(); return; }
    const viaKeyboard = !!(e && e.detail === 0);
    if (openPanel() && viaKeyboard && searchInput) {
      try { searchInput.focus({ preventScroll: true }); } catch (err) { searchInput.focus(); }
    }
  }
  function onToggleMouseDown(e) {
    // 保持 #msg 的焦点与光标位置，点击表情按钮不抢焦点（移动端也不弹键盘）
    e.preventDefault();
  }

  // ---------------------------------------------------------------------------
  // 输入事件
  // ---------------------------------------------------------------------------
  function onPanelMouseDown(e) {
    const t = e.target;
    if (t && t.closest && t.closest('.ep-emoji, .ep-tab, .ep-close')) {
      e.preventDefault(); // 保持 #msg 焦点；搜索框本身不拦截，允许正常聚焦输入
    }
  }

  function onTabsClick(e) {
    const tab = e.target && e.target.closest && e.target.closest('.ep-tab');
    if (tab) setCategory(tab.dataset.cat, false);
  }

  function onTabsKeyDown(e) {
    if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].indexOf(e.key) === -1 || !tabsEl) return;
    const tabs = Array.prototype.slice.call(tabsEl.querySelectorAll('.ep-tab'));
    if (!tabs.length) return;
    let idx = 0;
    for (let i = 0; i < tabs.length; i++) {
      if (tabs[i].dataset.cat === state.activeTab) { idx = i; break; }
    }
    if (e.key === 'ArrowLeft') idx = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === 'ArrowRight') idx = (idx + 1) % tabs.length;
    else if (e.key === 'Home') idx = 0;
    else if (e.key === 'End') idx = tabs.length - 1;
    e.preventDefault();
    setCategory(tabs[idx].dataset.cat, true);
  }

  function onBodyClick(e) {
    const btn = e.target && e.target.closest && e.target.closest('.ep-emoji');
    if (!btn) return;
    const emoji = btn.dataset.emoji;
    if (emoji) insertEmoji(emoji);
  }

  function onBodyFocusIn(e) {
    const btn = e.target && e.target.closest && e.target.closest('.ep-emoji');
    if (!btn) return;
    const idx = state.buttons.indexOf(btn);
    if (idx >= 0 && idx !== state.activeIndex) {
      state.activeIndex = idx;
      for (let i = 0; i < state.buttons.length; i++) state.buttons[i].tabIndex = i === idx ? 0 : -1;
    }
  }

  function onBodyKeyDown(e) {
    const key = e.key;
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].indexOf(key) === -1) return;
    if (!state.buttons.length) return;
    const cur = state.buttons.indexOf(document.activeElement);
    if (cur < 0) return;
    const cols = gridColumns();
    let next = cur;
    if (key === 'ArrowLeft') next = cur - 1;
    else if (key === 'ArrowRight') next = cur + 1;
    else if (key === 'ArrowUp') next = cur - cols;
    else if (key === 'ArrowDown') next = cur + cols;
    else if (key === 'Home') next = 0;
    else if (key === 'End') next = state.buttons.length - 1;
    e.preventDefault();
    setActiveIndex(next, true);
  }

  function onSearchInput() {
    if (!searchInput) return;
    state.query = searchInput.value || '';
    renderGrid();
  }

  function onSearchKeyDown(e) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (state.buttons.length) setActiveIndex(state.activeIndex || 0, true);
    }
  }

  function onCloseClick() {
    closePanel({ restoreFocus: true });
  }

  // ---------------------------------------------------------------------------
  // 核心：插入表情到 #msg 光标位置（不触碰宿主的 sendMsg / 消息结构）
  // ---------------------------------------------------------------------------
  function insertEmoji(emoji) {
    if (typeof emoji !== 'string' || !emoji) return false;
    const ta = document.getElementById('msg');
    if (!ta) return false;
    const len = typeof ta.value === 'string' ? ta.value.length : 0;
    let start = typeof ta.selectionStart === 'number' ? ta.selectionStart : len;
    let end = typeof ta.selectionEnd === 'number' ? ta.selectionEnd : start;
    if (start < 0 || start > len) start = len;
    if (end < start || end > len) end = start;
    try { ta.focus({ preventScroll: true }); } catch (e) { try { ta.focus(); } catch (err) {} }
    try {
      if (typeof ta.setRangeText === 'function') ta.setRangeText(emoji, start, end, 'end');
      else ta.value = ta.value.slice(0, start) + emoji + ta.value.slice(end);
    } catch (e) {
      ta.value = ta.value.slice(0, start) + emoji + ta.value.slice(end);
    }
    const pos = start + emoji.length;
    try { ta.selectionStart = ta.selectionEnd = pos; } catch (e) {}
    let ev;
    try {
      ev = new InputEvent('input', { bubbles: true, inputType: 'insertText', data: emoji });
    } catch (e) {
      ev = new Event('input', { bubbles: true });
    }
    ta.dispatchEvent(ev);
    addRecent(emoji);
    emit('insert', { emoji: emoji });
    return true;
  }

  // ---------------------------------------------------------------------------
  // 构建 DOM
  // ---------------------------------------------------------------------------
  function buildToggle() {
    toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.id = 'ep-toggle';
    toggleBtn.className = 'ep-toggle';
    toggleBtn.setAttribute('aria-label', '插入表情');
    toggleBtn.setAttribute('aria-haspopup', 'dialog');
    toggleBtn.setAttribute('aria-expanded', 'false');
    toggleBtn.setAttribute('aria-controls', 'ep-panel');
    toggleBtn.title = '表情 / Emoji';
    toggleBtn.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true">' +
      '<circle cx="12" cy="12" r="9"/>' +
      '<path d="M8.5 14.5a4 4 0 0 0 7 0"/>' +
      '<circle cx="9" cy="9.8" r="1.1" fill="currentColor" stroke="none"/>' +
      '<circle cx="15" cy="9.8" r="1.1" fill="currentColor" stroke="none"/>' +
      '</svg>';
  }

  function buildPanel() {
    panel = document.createElement('div');
    panel.id = 'ep-panel';
    panel.className = 'ep-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', '表情选择器');
    panel.hidden = true;

    const head = document.createElement('div');
    head.className = 'ep-head';

    searchInput = document.createElement('input');
    searchInput.type = 'search';
    searchInput.className = 'ep-search';
    searchInput.placeholder = '搜索表情 / Search emoji';
    searchInput.setAttribute('aria-label', '搜索表情');
    searchInput.setAttribute('autocomplete', 'off');
    searchInput.setAttribute('spellcheck', 'false');
    searchInput.addEventListener('input', onSearchInput);
    searchInput.addEventListener('keydown', onSearchKeyDown);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'ep-close';
    closeBtn.setAttribute('aria-label', '关闭表情选择器');
    closeBtn.title = '关闭';
    closeBtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';
    closeBtn.addEventListener('click', onCloseClick);

    head.appendChild(searchInput);
    head.appendChild(closeBtn);

    tabsEl = document.createElement('div');
    tabsEl.className = 'ep-tabs';
    tabsEl.setAttribute('role', 'tablist');
    tabsEl.setAttribute('aria-label', '表情分类');
    tabsEl.addEventListener('click', onTabsClick);
    tabsEl.addEventListener('keydown', onTabsKeyDown);

    bodyEl = document.createElement('div');
    bodyEl.className = 'ep-body';
    bodyEl.addEventListener('click', onBodyClick);
    bodyEl.addEventListener('keydown', onBodyKeyDown);
    bodyEl.addEventListener('focusin', onBodyFocusIn);

    const foot = document.createElement('div');
    foot.className = 'ep-foot';
    statusEl = document.createElement('span');
    statusEl.className = 'ep-status';
    statusEl.setAttribute('role', 'status');
    statusEl.setAttribute('aria-live', 'polite');
    const hint = document.createElement('span');
    hint.className = 'ep-hint';
    hint.setAttribute('aria-hidden', 'true');
    hint.textContent = '点击插入光标处';
    foot.appendChild(statusEl);
    foot.appendChild(hint);

    panel.appendChild(head);
    panel.appendChild(tabsEl);
    panel.appendChild(bodyEl);
    panel.appendChild(foot);
    panel.addEventListener('mousedown', onPanelMouseDown);
  }

  function mount() {
    if (state.mounted) return true;
    if (typeof document === 'undefined' || !document.body) return false;
    const bar = document.getElementById('bar');
    if (!bar) return false;

    buildPanel();
    buildToggle();

    const sendBtn = document.getElementById('send');
    if (sendBtn && sendBtn.parentNode === bar) bar.insertBefore(toggleBtn, sendBtn);
    else bar.appendChild(toggleBtn);

    const chat = document.getElementById('chat');
    if (chat && chat.parentNode) chat.parentNode.insertBefore(panel, chat.nextSibling);
    else document.body.appendChild(panel);

    ensureRecentLoaded();
    state.activeTab = loadCategory();
    state.query = '';
    state.activeIndex = 0;
    state.buttons = [];

    buildTabs();
    renderGrid();

    toggleBtn.addEventListener('click', onToggleClick);
    toggleBtn.addEventListener('mousedown', onToggleMouseDown);
    state.mounted = true;
    return true;
  }

  function unmount() {
    if (state.open) closePanel();
    if (toggleBtn) {
      toggleBtn.removeEventListener('click', onToggleClick);
      toggleBtn.removeEventListener('mousedown', onToggleMouseDown);
      if (toggleBtn.parentNode) toggleBtn.parentNode.removeChild(toggleBtn);
    }
    if (panel && panel.parentNode) panel.parentNode.removeChild(panel);
    toggleBtn = null;
    panel = null;
    searchInput = null;
    tabsEl = null;
    bodyEl = null;
    gridEl = null;
    statusEl = null;
    state.buttons = [];
    state.mounted = false;
  }

  // ---------------------------------------------------------------------------
  // 公开 API
  // ---------------------------------------------------------------------------
  const api = {
    version: VERSION,
    enable: function () {
      storageSet(FLAG_KEY, '1');
      return mount();
    },
    disable: function () {
      storageSet(FLAG_KEY, '0');
      unmount();
    },
    isEnabled: function () { return !!state.mounted; },
    isOpen: function () { return !!state.open; },
    open: function () { return openPanel(); },
    close: function () { closePanel(); },
    toggle: function () {
      if (state.open) closePanel();
      else openPanel();
    },
    insert: function (emoji) { return insertEmoji(emoji); },
    categories: function () {
      return [{ id: 'recent', label: '最近', count: RECENT_MAX }].concat(CATEGORIES.map(function (c) {
        return { id: c.id, label: c.label, count: c.items.length };
      }));
    },
    on: function (type, fn) {
      if (listeners[type] && typeof fn === 'function') listeners[type].add(fn);
    },
    off: function (type, fn) {
      if (listeners[type]) listeners[type].delete(fn);
    }
  };

  window.ChatEmojiPicker = api;

  // 自动初始化（DOM 就绪后；被开关禁用时只暴露 API，不挂载任何 DOM）
  function autoInit() {
    if (flagEnabled()) mount();
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', autoInit, { once: true });
  } else {
    autoInit();
  }
})();
