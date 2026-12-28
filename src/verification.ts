/**
 * 验证码 & 验证链接提取模块
 *
 * 参考: https://github.com/ZeroPointSix/outlookEmailPlus/blob/main/outlook_web/services/verification_extractor.py
 * 移植为 TypeScript，适配 Cloudflare Workers 环境（无 DOM API）。
 */

// ─── 常量 ───────────────────────────────────────────────

// 分组格式要先于连续字符匹配，否则 1234 5678 会被截成 1234。
const CODE_FORMATS = [
  /\d{4}[ -]\d{4}|\d{3}[ -]\d{3}|\d{2}(?:[ -]\d{2}){1,3}/,
  /\d(?:[\s-]\d){3,7}/,
  /(?!(?:otp|pin|code)-)[a-z0-9]{3,4}-[a-z0-9]{3,4}/,
  /[a-z0-9]{4,8}/,
];
const CODE_CANDIDATE = new RegExp(`\\b(?:${CODE_FORMATS.map(format => format.source).join('|')})\\b`, 'gi');
const CODE_LABEL = /验证码|动态码|校验码|激活码|安全码|登录码|确认码|认证码|动态口令|一次性密码|\b(?:otp|pin|passcode|one[ -]?time password|(?:verification|security|confirmation|one[ -]?time|sign[ -]?in|login|access|authentication) code)\b/i;
const AUTH_HINT = /验证|登录|认证|校验|\b(?:verify|verification|confirm|sign[ -]?in|log[ -]?in|authenticate|authentication|(?:your|this|the) code)\b/i;

// 提示语可以在前面 ("Your code is ...")，也可以在后面 ("... is your Example login code")。
const LABEL_BEFORE = new RegExp(String.raw`(?:${CODE_LABEL.source}|\bcode)$`, 'i');
const LABEL_AFTER = new RegExp(
  String.raw`^[\s"'】),，\]\x60*-]*(?:is\b|是|为)[^!?。！？:\n\d]{0,48}(?:${CODE_LABEL.source}|\bcode\b)`, 'i',
);
const PROMOTION = /%\s*off\b|\b(?:coupon|promo code|deal code|discount code|offer valid|at checkout)\b|折扣码|优惠码/i;
const OFFER = /\b(?:promo|discount|deal|offer|checkout|redeem|save \d+)\b|折扣|优惠|促销/i;
const OTHER_LABEL = /(?:\b(?:promo|discount|coupon|postal|zip|referral|reference|product|area|tracking|order|error|qr)\s+code\b|优惠码|折扣码|邮编)$/i;
const TRANSACTION = /\b(?:order|receipt|invoice|payment)\b|订单|收据|发票|账单/i;
const OTHER_NUMBER = /(?:\b(?:order|invoice|reference|ticket|id|phone|call|ending in)|订单号?|编号|尾号|电话|客服|[$¥€©])[\s:#-]*$/i;
const UNIT_AFTER = /^\s*(?:年|月|天|小时|分钟|秒|元|%|seconds?\b|minutes?\b|hours?\b|days?\b)/i;

/** HTTP(S) 链接 */
const LINK_RE = /https?:\/\/[^\s<>"{}|\\^`[\]]+/gi;

/** 验证链接优先关键词 */
const LINK_KEYWORDS = [
  'verify',
  'confirmation',
  'confirm',
  'activate',
  'validation',
];

/** 验证上下文短语（出现在邮件正文中表明该邮件是验证邮件） */
const LINK_CONTEXT_PHRASES = [
  'verify your email',
  'verify your account',
  'verify your address',
  'confirm your email',
  'confirm your account',
  'confirm your address',
  'activate your email',
  'activate your account',
  'email verification',
  'account verification',
  '验证您的邮箱',
  '验证你的邮箱',
  '验证您的账户',
  '验证你的账户',
  '验证您的账号',
  '验证你的账号',
  '确认您的邮箱',
  '确认你的邮箱',
  '确认您的账户',
  '确认你的账户',
  '激活您的账户',
  '激活你的账户',
  '激活您的邮箱',
  '激活你的邮箱',
  '邮箱验证',
  '账号验证',
  '账户验证',
];

// ─── 结果类型 ─────────────────────────────────────────────

export interface VerificationInfo {
  verificationCode: string | null;
  verificationLink: string | null;
}

// ─── HTML → 纯文本 ────────────────────────────────────────

/** 简单 HTML 转纯文本（正则剥离，适合 Worker 无 DOM 环境） */
function htmlToText(html: string): string {
  // 忽略注释、引用的旧邮件和常见的隐藏预览文字。
  let text = html.replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(style|script|head|blockquote)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(div|span|p|td)\b[^>]*(?:display\s*:\s*none|visibility\s*:\s*hidden)[^>]*>[\s\S]*?<\/\1>/gi, ' ');
  // <br> / <p> / <div> / <tr> → 换行
  text = text.replace(/<\s*(br|\/p|\/div|\/tr|\/li)[^>]*>/gi, '\n');
  // 剥离所有标签
  text = text.replace(/<[^>]+>/g, ' ');
  // 解码常见 HTML 实体
  text = decodeHtmlEntities(text);
  // 合并空白
  text = text.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  return text;
}

/** 解码常见 HTML 实体 */
function decodeHtmlEntities(text: string): string {
  const entities: Record<string, string> = {
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&#39;': "'",
    '&apos;': "'",
    '&nbsp;': ' ',
    '&#160;': ' ',
  };
  let result = text;
  for (const [entity, char] of Object.entries(entities)) {
    result = result.replaceAll(entity, char);
  }
  // 数字实体 &#NNN; / &#xHHH;
  result = result.replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)));
  result = result.replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  return result;
}

// ─── 验证码提取 ────────────────────────────────────────────

function normalizeCodeText(text: string): string {
  const visible = text.normalize('NFKC')
    .replace(/[\u00ad\u200b-\u200f\u2060\ufeff]|&(?:zwnj|zwj|shy|ZeroWidthSpace);/gi, '')
    .replace(/^[ \t]*>.*$/gm, '')
    .replace(LINK_RE, ' ')
    .replace(/\bwww\.\S+/gi, ' ')
    .replace(/[‐‑‒–—]/g, '-')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .trim();
  return visible.includes('@') ? visible.replace(/[\w.+%-]{1,64}@[\w.-]+/g, ' ').trim() : visible;
}

function codeConfidence(value: string, before: string, after: string, title: string, promotional: boolean): number {
  // 排除日期、电话片段、有效期和无关编号。明确标注的 4 位验证码可以恰好像年份。
  if (OTHER_NUMBER.test(before) || UNIT_AFTER.test(after) ||
      /\d[./-]$/.test(before) || /^[./-]\d/.test(after)) return 0;

  // 只跳过提示语和验证码之间常见的连接词、括号说明、标点。
  const label = before.replace(/\bG-$/, '').replace(/[\s:=#"'【[(<\x60*-]+$/, '')
    .replace(/(?:\s+for\s+[^\n:!?\d]{1,40}|\s+(?:below )?to (?:continue|sign in|log in|verify)|\([^()\n]{1,32}\)|\bis|为|是|如下)$/i, '')
    .trimEnd();
  if (OTHER_LABEL.test(label)) return 0;
  const context = title + '\n' + before + '\n' + after;
  const specific = CODE_LABEL.test(context);
  if (!specific && (promotional || OFFER.test(context))) return 0;
  if (LABEL_BEFORE.test(label) || LABEL_AFTER.test(after) ||
      (/^\s*[-:]/.test(after) && CODE_LABEL.test(after.slice(0, 48)))) return 3;
  if (/^(?:19|20)\d{2}$/.test(value)) return 0;

  const hinted = specific || AUTH_HINT.test(context) || /^code$/i.test(title);
  if (hinted && (/(?:\b(?:enter|use|type|verification)|输入|使用)\s*[:#]?\s*$/i.test(before) ||
      /^\s+to (?:sign in|log in|verify|confirm)\b/i.test(after))) return 2;
  if (!before && !after && (!title || title === value) && /^\d{6}$/.test(value)) return 1;
  // 模板常将验证码单独放一行，提示语在主题或上一个段落。
  if (!specific && TRANSACTION.test(title)) return 0;
  if (hinted && /(?:^|\n) *$/.test(before) && /^ *[.!。！]? *(?:\n|$)/.test(after)) return 1;
  if (!before && specific && /^\d{6}$/.test(value) && /^[.!。！]/.test(after)) return 1;
  return 0;
}

function extractCode(subject: string, plainText: string, htmlText: string): string | null {
  const title = subject === '(no subject)' ? '' : normalizeCodeText(subject);
  const parts = [title, normalizeCodeText(plainText), normalizeCodeText(htmlText)];
  // 优惠信息可能只在另一种正文格式中出现。明确标注的验证码仍然有效。
  const promotional = parts.some(part => PROMOTION.test(part));
  let best = 0;
  let code: string | null = null;

  // 各部分独立匹配，避免把主题中的提示和正文中的无关编号拼在一起。
  for (const [index, text] of parts.entries()) {
    for (const match of text.matchAll(CODE_CANDIDATE)) {
      const value = match[0].replace(/[\s-]/g, '');
      if (!/\d/.test(value)) continue;
      const end = match.index + match[0].length;
      const before = text.slice(Math.max(0, match.index - 80), match.index);
      const after = text.slice(end, end + 80);
      // 长号码拆成单个数字排版时，不取前八位或后八位。
      if (match[0] !== value && (/\d $/.test(before) || /^ \d/.test(after))) continue;
      const confidence = codeConfidence(value, before, after, title.slice(0, 160), promotional);
      if (!confidence) continue;

      // 同样明确时优先主题。纯文本和 HTML 重复不加分，同级冲突时不猜。
      const rank = confidence * 2 + (index === 0 ? 1 : 0);
      if (rank > best) {
        best = rank;
        code = value;
      } else if (rank === best && code !== value) {
        code = null;
      }
    }
  }
  return code;
}

// ─── 链接提取 ─────────────────────────────────────────────

/** 提取所有 HTTP(S) 链接，去重保序 */
function extractLinks(content: string): string[] {
  if (!content) return [];

  const matches = content.matchAll(new RegExp(LINK_RE.source, 'gi'));
  const seen = new Set<string>();
  const result: string[] = [];

  for (const m of matches) {
    // 清理末尾标点
    const cleaned = m[0].replace(/[.,;:!?)\]>'\"]+$/, '');
    if (!seen.has(cleaned)) {
      seen.add(cleaned);
      result.push(cleaned);
    }
  }

  return result;
}

/**
 * 从链接列表中选出最可能的验证链接。
 * 优先选含 verify/confirm/activate 等关键词的链接。
 */
function pickVerificationLink(links: string[], fullText: string): string | null {
  if (!links.length) return null;

  // 优先：URL 本身含验证关键词
  for (const kw of LINK_KEYWORDS) {
    for (const link of links) {
      if (link.toLowerCase().includes(kw)) {
        return link;
      }
    }
  }

  // 其次：如果邮件正文含验证上下文短语，说明是验证邮件，取第一个链接
  const textLower = fullText.toLowerCase();
  for (const phrase of LINK_CONTEXT_PHRASES) {
    if (textLower.includes(phrase.toLowerCase())) {
      return links[0];
    }
  }

  return null;
}

// ─── 对外主函数 ────────────────────────────────────────────

/**
 * 从邮件内容提取验证码和验证链接。
 *
 * @param subject  邮件主题
 * @param textBody 纯文本正文（可为 null）
 * @param htmlBody HTML 正文（可为 null）
 */
export function extractVerificationInfo(
  subject: string | null,
  textBody: string | null,
  htmlBody: string | null,
): VerificationInfo {
  // 组合可用文本
  const subjectText = subject?.trim() ?? '';
  const plainText = textBody?.trim() ?? '';
  const htmlText = htmlBody ? htmlToText(htmlBody) : '';

  const verificationCode = extractCode(subjectText, plainText, htmlText);

  // 链接：从所有文本源（包括原始 HTML，因为 href 可能在纯文本中丢失）提取
  const fullText = [subjectText, plainText, htmlText].filter(Boolean).join(' ');
  const allContent = [subjectText, plainText, htmlBody ?? ''].filter(Boolean).join(' ');
  const allLinks = extractLinks(allContent);
  const verificationLink = pickVerificationLink(allLinks, fullText);

  return {
    verificationCode,
    verificationLink,
  };
}
