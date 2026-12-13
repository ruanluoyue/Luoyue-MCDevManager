import type { LocaleDictionary, NonDefaultLocaleId } from "./types";

/**
 * Hand-crafted contextual translations for the Language Switcher UI itself
 * and core short strings introduced in v2.3.0. Merged automatically into every
 * non-default locale dictionary at load time.
 */
export const SWITCHER_UI_OVERLAY: Record<NonDefaultLocaleId, LocaleDictionary> = {
  "zh-TW": {
    exact: {
      "界面语言": "介面語言",
      "语言设置": "語言設定",
      "切换应用显示语言，点击实时预览（仅翻译界面，不翻译资源名称、玩家评论与玩家 ID）":
        "切換應用程式顯示語言，點擊即時預覽（僅翻譯介面，不翻譯資源名稱、玩家評論與玩家 ID）",
      "仅翻译界面内容；资源名称、玩家评论与玩家 ID 将保留原始文本。":
        "僅翻譯介面內容；資源名稱、玩家評論與玩家 ID 將保留原始文字。",
      "默认": "預設",
      "切换界面语言": "切換介面語言",
      "语言": "語言",
      "统计范围、折算比例与界面语言": "統計範圍、換算比例與介面語言",
      "配置联大商品统计范围、钻石折算比例与界面显示语言": "設定連線大廳商品統計範圍、鑽石換算比例與介面顯示語言",
      "切换语言": "切換語言",
      "识别存档": "辨識存檔",
      "原图尺寸：": "原圖尺寸：",
    },
    templates: [
      ["当前语言：{0}", "目前語言：{0}"],
      ["原图尺寸：{0} × {1} px", "原圖尺寸：{0} × {1} px"],
      ["{0} 分钟前", "{0} 分鐘前"],
      ["{0} 小时前", "{0} 小時前"],
      ["{0} 天前", "{0} 天前"],
    ],
  },
  "zh-HK": {
    exact: {
      "界面语言": "介面語言",
      "语言设置": "語言設定",
      "切换应用显示语言，点击实时预览（仅翻译界面，不翻译资源名称、玩家评论与玩家 ID）":
        "切換應用程式顯示語言，點按即時預覽（只翻譯介面，不會翻譯資源名稱、玩家評論及玩家 ID）",
      "仅翻译界面内容；资源名称、玩家评论与玩家 ID 将保留原始文本。":
        "只翻譯介面內容；資源名稱、玩家評論及玩家 ID 會保留原文。",
      "默认": "預設",
      "切换界面语言": "切換介面語言",
      "语言": "語言",
      "统计范围、折算比例与界面语言": "統計範圍、折算比例及介面語言",
      "配置联大商品统计范围、钻石折算比例与界面显示语言": "設定大廳商品統計範圍、鑽石折算比例及介面顯示語言",
      "切换语言": "切換語言",
      "识别存档": "識別存檔",
      "原图尺寸：": "原圖尺寸：",
    },
    templates: [
      ["当前语言：{0}", "目前語言：{0}"],
      ["原图尺寸：{0} × {1} px", "原圖尺寸：{0} × {1} px"],
      ["{0} 分钟前", "{0} 分鐘前"],
      ["{0} 小时前", "{0} 小時前"],
      ["{0} 天前", "{0} 日前"],
    ],
  },
  en: {
    exact: {
      "界面语言": "Interface Language",
      "语言设置": "Language Settings",
      "切换应用显示语言，点击实时预览（仅翻译界面，不翻译资源名称、玩家评论与玩家 ID）":
        "Choose the display language with instant preview (UI only — resource names, player comments, and player IDs remain untouched)",
      "仅翻译界面内容；资源名称、玩家评论与玩家 ID 将保留原始文本。":
        "Translates the interface only; resource names, player comments, and player IDs stay in their original text.",
      "默认": "Default",
      "切换界面语言": "Switch interface language",
      "语言": "Language",
      "统计范围、折算比例与界面语言": "Stats scope, conversion ratio & language",
      "配置联大商品统计范围、钻石折算比例与界面显示语言":
        "Configure Multiplayer Lobby Store inclusion, diamond payout ratio, and interface language",
      "切换语言": "Language",
      "识别存档": "Inspect World",
      "原图尺寸：": "Original size: ",
    },
    templates: [
      ["当前语言：{0}", "Current: {0}"],
      ["原图尺寸：{0} × {1} px", "Original size: {0} × {1} px"],
      ["{0} 分钟前", "{0}m ago"],
      ["{0} 小时前", "{0}h ago"],
      ["{0} 天前", "{0}d ago"],
    ],
  },
  ja: {
    exact: {
      "界面语言": "表示言語",
      "语言设置": "言語設定",
      "切换应用显示语言，点击实时预览（仅翻译界面，不翻译资源名称、玩家评论与玩家 ID）":
        "アプリの表示言語を選択（クリックで即時プレビュー。UIのみ翻訳し、リソース名・コメント・プレイヤーIDは原文のまま表示）",
      "仅翻译界面内容；资源名称、玩家评论与玩家 ID 将保留原始文本。":
        "翻訳対象はUIのみです。リソース名・プレイヤーのコメント・プレイヤーIDは原文のまま表示されます。",
      "默认": "既定",
      "切换界面语言": "表示言語を切り替え",
      "语言": "言語",
      "统计范围、折算比例与界面语言": "集計範囲・換算レート・表示言語",
      "配置联大商品统计范围、钻石折算比例与界面显示语言":
        "マルチロビー商品の集計範囲、ダイヤ換算レート、および表示言語を設定します",
      "切换语言": "言語切替",
      "识别存档": "ワールドを解析",
      "原图尺寸：": "元画像サイズ：",
    },
    templates: [
      ["当前语言：{0}", "現在の言語：{0}"],
      ["原图尺寸：{0} × {1} px", "元画像サイズ：{0} × {1} px"],
      ["{0} 分钟前", "{0}分前"],
      ["{0} 小时前", "{0}時間前"],
      ["{0} 天前", "{0}日前"],
    ],
  },
  ko: {
    exact: {
      "界面语言": "인터페이스 언어",
      "语言设置": "언어 설정",
      "切换应用显示语言，点击实时预览（仅翻译界面，不翻译资源名称、玩家评论与玩家 ID）":
        "앱 표시 언어를 선택하세요(클릭 즉시 미리보기 · UI만 번역되며 리소스 이름, 플레이어 댓글 및 ID는 원문 유지)",
      "仅翻译界面内容；资源名称、玩家评论与玩家 ID 将保留原始文本。":
        "인터페이스만 번역됩니다. 리소스 이름, 플레이어 댓글, 플레이어 ID는 원문 그대로 표시됩니다.",
      "默认": "기본값",
      "切换界面语言": "인터페이스 언어 전환",
      "语言": "언어",
      "统计范围、折算比例与界面语言": "통계 범위, 환산 비율 및 언어",
      "配置联大商品统计范围、钻石折算比例与界面显示语言":
        "멀티 로비 상품 통계 범위, 다이아 환산 비율 및 표시 언어를 설정합니다",
      "切换语言": "언어 전환",
      "识别存档": "월드 분석",
      "原图尺寸：": "원본 크기: ",
    },
    templates: [
      ["当前语言：{0}", "현재 언어: {0}"],
      ["原图尺寸：{0} × {1} px", "원본 크기: {0} × {1} px"],
      ["{0} 分钟前", "{0}분 전"],
      ["{0} 小时前", "{0}시간 전"],
      ["{0} 天前", "{0}일 전"],
    ],
  },
  de: {
    exact: {
      "界面语言": "Anzeigesprache",
      "语言设置": "Spracheinstellungen",
      "切换应用显示语言，点击实时预览（仅翻译界面，不翻译资源名称、玩家评论与玩家 ID）":
        "Anzeigesprache mit Live-Vorschau wählen (nur Oberfläche – Ressourcennamen, Spielerkommentare und Spieler-IDs bleiben unverändert)",
      "仅翻译界面内容；资源名称、玩家评论与玩家 ID 将保留原始文本。":
        "Übersetzt nur die Benutzeroberfläche; Ressourcennamen, Spielerkommentare und Spieler-IDs bleiben im Original.",
      "默认": "Standard",
      "切换界面语言": "Anzeigesprache wechseln",
      "语言": "Sprache",
      "统计范围、折算比例与界面语言": "Statistikbereich, Umrechnung & Sprache",
      "配置联大商品统计范围、钻石折算比例与界面显示语言":
        "Lobby-Store-Einbeziehung, Diamant-Umrechnungsfaktor und Anzeigesprache festlegen",
      "切换语言": "Sprache",
      "识别存档": "Welt analysieren",
      "原图尺寸：": "Originalgröße: ",
    },
    templates: [
      ["当前语言：{0}", "Aktiv: {0}"],
      ["原图尺寸：{0} × {1} px", "Originalgröße: {0} × {1} px"],
      ["{0} 分钟前", "vor {0} Min."],
      ["{0} 小时前", "vor {0} Std."],
      ["{0} 天前", "vor {0} Tagen"],
    ],
  },
  es: {
    exact: {
      "界面语言": "Idioma de la interfaz",
      "语言设置": "Ajustes de idioma",
      "切换应用显示语言，点击实时预览（仅翻译界面，不翻译资源名称、玩家评论与玩家 ID）":
        "Elige el idioma con vista previa en vivo (solo interfaz: los nombres de recursos, comentarios e IDs de jugadores no se traducen)",
      "仅翻译界面内容；资源名称、玩家评论与玩家 ID 将保留原始文本。":
        "Solo traduce la interfaz; los nombres de recursos, comentarios e IDs de jugadores conservan su texto original.",
      "默认": "Predeterminado",
      "切换界面语言": "Cambiar idioma de la interfaz",
      "语言": "Idioma",
      "统计范围、折算比例与界面语言": "Alcance, tasa de cambio e idioma",
      "配置联大商品统计范围、钻石折算比例与界面显示语言":
        "Configura el alcance de la Tienda de Lobby, la tasa de diamantes y el idioma",
      "切换语言": "Idioma",
      "识别存档": "Analizar mundo",
      "原图尺寸：": "Tamaño original: ",
    },
    templates: [
      ["当前语言：{0}", "Actual: {0}"],
      ["原图尺寸：{0} × {1} px", "Tamaño original: {0} × {1} px"],
      ["{0} 分钟前", "hace {0} min"],
      ["{0} 小时前", "hace {0} h"],
      ["{0} 天前", "hace {0} d"],
    ],
  },
  fr: {
    exact: {
      "界面语言": "Langue de l’interface",
      "语言设置": "Paramètres de langue",
      "切换应用显示语言，点击实时预览（仅翻译界面，不翻译资源名称、玩家评论与玩家 ID）":
        "Choisissez la langue avec aperçu instantané (interface uniquement — noms de ressources, avis et IDs joueurs inchangés)",
      "仅翻译界面内容；资源名称、玩家评论与玩家 ID 将保留原始文本。":
        "Traduit uniquement l’interface ; les noms de ressources, commentaires et IDs de joueurs restent tels quels.",
      "默认": "Par défaut",
      "切换界面语言": "Changer la langue de l’interface",
      "语言": "Langue",
      "统计范围、折算比例与界面语言": "Périmètre, taux et langue",
      "配置联大商品统计范围、钻石折算比例与界面显示语言":
        "Configurer l’inclusion de la boutique Lobby, le taux de diamants et la langue",
      "切换语言": "Langue",
      "识别存档": "Analyser le monde",
      "原图尺寸：": "Dimensions d’origine : ",
    },
    templates: [
      ["当前语言：{0}", "Actuelle : {0}"],
      ["原图尺寸：{0} × {1} px", "Dimensions d’origine : {0} × {1} px"],
      ["{0} 分钟前", "il y a {0} min"],
      ["{0} 小时前", "il y a {0} h"],
      ["{0} 天前", "il y a {0} j"],
    ],
  },
  ru: {
    exact: {
      "界面语言": "Язык интерфейса",
      "语言设置": "Настройки языка",
      "切换应用显示语言，点击实时预览（仅翻译界面，不翻译资源名称、玩家评论与玩家 ID）":
        "Выберите язык с мгновенным предпросмотром (переводится только интерфейс; названия ресурсов, отзывы и ID игроков не меняются)",
      "仅翻译界面内容；资源名称、玩家评论与玩家 ID 将保留原始文本。":
        "Переводится только интерфейс; названия ресурсов, комментарии и ID игроков сохраняют исходный текст.",
      "默认": "По умолчанию",
      "切换界面语言": "Сменить язык интерфейса",
      "语言": "Язык",
      "统计范围、折算比例与界面语言": "Охват, коэффициент и язык",
      "配置联大商品统计范围、钻石折算比例与界面显示语言":
        "Настройка учёта товаров Лобби, коэффициента алмазов и языка интерфейса",
      "切换语言": "Язык",
      "识别存档": "Проверить мир",
      "原图尺寸：": "Исходный размер: ",
    },
    templates: [
      ["当前语言：{0}", "Текущий: {0}"],
      ["原图尺寸：{0} × {1} px", "Исходный размер: {0} × {1} px"],
      ["{0} 分钟前", "{0} мин. назад"],
      ["{0} 小时前", "{0} ч. назад"],
      ["{0} 天前", "{0} дн. назад"],
    ],
  },
};
