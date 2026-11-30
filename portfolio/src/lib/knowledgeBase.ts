import aboutContent from "../content/about.json";
import calendarContent from "../content/calendar.json";
import experienceContent from "../content/experience.json";
import projectsContent from "../content/projects.json";
import {
  ACHIEVEMENTS,
  CONTACT_LINKS,
  EDUCATION,
  EXPERIENCE,
  PORTFOLIO_HEADER,
  PROJECTS,
  SKILL_GROUPS,
  SPOKEN_LANGUAGES,
} from "../data/portfolioCatalog";
import { resumeData } from "../data/resumeData";

export type ChatRole = "user" | "assistant";

export interface ChatMessage {
  role: ChatRole;
  content: string;
}

export interface LivePageContext {
  activeSection?: string;
  projectCategory?: string;
  visitorTimezone?: string;
}

export interface QuickAction {
  label: string;
  href: string;
  kind: "scroll" | "external" | "download" | "mailto";
}

export interface KnowledgeChunk {
  id: string;
  category:
    | "identity"
    | "experience"
    | "project"
    | "skills"
    | "dsa"
    | "education"
    | "contact"
    | "principles";
  title: string;
  sectionAnchor?: string;
  keywords: string[];
  aliases: string[];
  summary: string;
  bullets: string[];
  metrics: string[];
  actions: QuickAction[];
  defaultFollowups: string[];
}

const TCS_START_YEAR = 2024;
const TCS_START_MONTH = 9; // September 2024

const ENGINEERING_PRINCIPLES = [
  "Measure before and after — every optimisation needs a number.",
  "Ship in small, testable slices that stay reversible.",
  "Leave the system easier to operate than I found it.",
];

const WRITING_TOPICS = [
  "Mastering Data Structures and Algorithms (700+ problems, LeetCode 1672 roadmap)",
  "Building Scalable REST APIs with Spring Boot and Hibernate (pagination, caching, rate limiting)",
  "Effective Problem-Solving Strategies for Technical Interviews (UMPIRE framework)",
  "Understanding React Server Components in Next.js 15",
];

function stripHtml(text: string): string {
  return text.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").trim();
}

/**
 * Compute Aritra's real-time TCS tenure relative to `now` (UTC/IST calendar months).
 */
export function computeTcsTenure(now: Date = new Date()): {
  months: number;
  label: string;
} {
  const istParts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "numeric",
  }).formatToParts(now);

  const currentYear = Number(
    istParts.find((p) => p.type === "year")?.value ?? now.getUTCFullYear()
  );
  const currentMonth = Number(
    istParts.find((p) => p.type === "month")?.value ?? now.getUTCMonth() + 1
  );

  const months = Math.max(
    1,
    (currentYear - TCS_START_YEAR) * 12 + (currentMonth - TCS_START_MONTH)
  );
  const years = Math.floor(months / 12);
  const remMonths = months % 12;

  const yearPart = years > 0 ? `${years} yr${years > 1 ? "s" : ""}` : "";
  const monthPart =
    remMonths > 0 ? `${remMonths} mo${remMonths > 1 ? "s" : ""}` : "";
  const label = [yearPart, monthPart].filter(Boolean).join(" ") || "2+ yrs";

  return { months, label };
}

/**
 * Format current IST date/time for real-time contextual grounding.
 */
export function getRealtimeClockContext(now: Date = new Date()): {
  dateIst: string;
  timeIst: string;
  tenureLabel: string;
} {
  const dateIst = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "long",
  }).format(now);
  const timeIst = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    timeStyle: "short",
    hour12: true,
  }).format(now);
  const { label: tenureLabel } = computeTcsTenure(now);

  return { dateIst, timeIst, tenureLabel };
}

/**
 * Unified, grounded knowledge chunks compiled from portfolioCatalog, resumeData,
 * and src/content/*.json so live LLM & local contextual answers stay in sync.
 */
export function buildKnowledgeChunks(now: Date = new Date()): KnowledgeChunk[] {
  const { label: tenureLabel } = computeTcsTenure(now);
  const primaryExp = EXPERIENCE[0];
  const elementRole = experienceContent.find((e) => e.id === "element-fleet");
  const ultimatixRole = experienceContent.find((e) => e.id === "ultimatix");

  const algoguru = PROJECTS.find((p) => p.id === "algoguru");
  const algoguruJson = projectsContent.find((p) => p.id === "algoguru");
  const microservices = PROJECTS.find(
    (p) => p.id === "microservices-modernization"
  );
  const visualizer = PROJECTS.find((p) => p.id === "algorithm-visualizer");
  const huffzip = PROJECTS.find((p) => p.id === "huffzip");
  const leetcodeVault = PROJECTS.find((p) => p.id === "leetcode-vault");
  const chatgptStudio = PROJECTS.find((p) => p.id === "chatgpt-studio");

  const exposePhone = process.env.CHAT_EXPOSE_PHONE === "true";

  const contactBullets = [
    `Email: [${CONTACT_LINKS.email}](mailto:${CONTACT_LINKS.email}) (best for interviews & role discussions).`,
    `LinkedIn: [linkedin.com/in/aritra-dutta-rick20](${CONTACT_LINKS.linkedin}) and GitHub: [github.com/Aritradutta2002](${CONTACT_LINKS.github}).`,
    `Verified Résumé: [Download Résumé PDF](${CONTACT_LINKS.resumePdf}) or view interactive print version at [/resume](/resume).`,
  ];
  if (exposePhone) {
    contactBullets.push("Phone: +91 62956 99190 (available on résumé).");
  }

  return [
    {
      id: "identity",
      category: "identity",
      title: "Who I Am & Availability",
      sectionAnchor: "#about",
      keywords: [
        "who",
        "yourself",
        "about",
        "aritra",
        "intro",
        "summary",
        "profile",
        "bio",
        "role",
        "available",
        "availability",
        "notice",
        "hire",
        "hiring",
        "relocate",
        "location",
        "bhubaneswar",
        "languages",
        "spoken",
      ],
      aliases: ["tell me about yourself", "who are you", "what do you do"],
      summary: `I'm ${PORTFOLIO_HEADER.name}, a ${PORTFOLIO_HEADER.role} at ${PORTFOLIO_HEADER.company} based in ${PORTFOLIO_HEADER.location}, with ${tenureLabel} of production experience (Sep 2024 – Present) and ${PORTFOLIO_HEADER.availability.toLowerCase()}.`,
      bullets: [
        `I specialize in modernizing enterprise Java microservices (**Java 21**, **Spring Boot 4**, **Azure PaaS**) with up to **20×–30× API latency reductions**.`,
        `Outside work, I built **[AlgoGuru](${CONTACT_LINKS.algoguru})** end-to-end — a live competitive programming platform with an autonomous RAG AI tutor (**Guru Bot**).`,
        `I've solved **700+ DSA problems** (**LeetCode 1672**, **CodeChef 1708 / 3★**), graduated with **8.79 CGPA**, and speak ${SPOKEN_LANGUAGES.join(", ")}.`,
      ],
      metrics: [
        tenureLabel,
        "20×–30× API speedup",
        "700+ DSA solved",
        "8.79 CGPA",
      ],
      actions: [
        { label: "Jump to About", href: "#about", kind: "scroll" },
        { label: "Download Résumé", href: CONTACT_LINKS.resumePdf, kind: "download" },
      ],
      defaultFollowups: [
        "Walk me through your TCS modernization work",
        "Tell me about AlgoGuru and Guru Bot",
        "What roles are you targeting next?",
      ],
    },
    {
      id: "tcs-overview",
      category: "experience",
      title: "Enterprise Engineering at TCS",
      sectionAnchor: "#experience",
      keywords: [
        "tcs",
        "tata",
        "experience",
        "work",
        "job",
        "career",
        "enterprise",
        "modernization",
        "modernisation",
        "remediation",
        "java 21",
        "java 8",
        "spring boot",
        "azure",
        "jboss",
        "tomcat",
        "aws transform",
        "atx",
        "jenkins",
        "docker",
        "sonarqube",
        "jacoco",
        "ci/cd",
        "postman",
        "swagger",
        "copilot",
        "claude",
        "20x",
        "speedup",
        "latency",
      ],
      aliases: [
        "work experience",
        "what do you do at tcs",
        "how did you get 20x speedup",
      ],
      summary: `I've worked full-time as a System Engineer at Tata Consultancy Services (${primaryExp?.period}, ${tenureLabel}) in Bhubaneswar, leading Java microservices modernization and cloud migrations.`,
      bullets: [
        `Led the remediation phase migrating legacy **Java 8 / Spring Boot 1.x** microservices to **Java 21 / Spring Boot 4.x** (using **AWS Transform** for dependency upgrades and validation).`,
        `Migrated mission-critical apps from on-prem **JBoss** to **Azure Tomcat PaaS** with health probes, zero-downtime deployment slots, and **Jenkins + Docker + SonarQube + JaCoCo** CI/CD pipelines.`,
        `Refactored complex SQL joins and REST endpoints for up to **20× faster response times** in production, validated via Postman and Swagger/OpenAPI.`,
        ...(resumeData.experience[0]?.bullets.slice(5, 10).map(stripHtml) ?? []),
      ],
      metrics: ["Java 8 → 21", "Spring Boot 1.x → 4.x", "20× API speedup"],
      actions: [
        { label: "View Experience", href: "#experience", kind: "scroll" },
        { label: "Download Résumé", href: CONTACT_LINKS.resumePdf, kind: "download" },
      ],
      defaultFollowups: [
        "Tell me about the Element Fleet monolith carve-out",
        "How did you handle the Oracle to PostgreSQL migration?",
        "What CI/CD & testing setup did you build?",
      ],
    },
    {
      id: "tcs-element-fleet",
      category: "experience",
      title: "Element Fleet Management (via TCS)",
      sectionAnchor: "#experience",
      keywords: [
        "element",
        "fleet",
        "ideclare",
        "monolith",
        "carve",
        "jwt",
        "spring security",
        "junit",
        "2000",
        "test",
        "tests",
        "microservices",
        "azure",
        "jboss",
        "aws transform",
      ],
      aliases: ["ideclare monolith", "element fleet project", "junit testing"],
      summary: elementRole
        ? `On the Element Fleet Management engagement (${elementRole.period}), I modernize fleet-management microservices and carved out legacy monolithic modules.`
        : "Modernized fleet-management Java microservices onto Azure PaaS.",
      bullets: elementRole?.bullets ?? [],
      metrics: ["2,000+ JUnit tests", "20× faster APIs", "JWT Spring Security"],
      actions: [
        { label: "Jump to Experience", href: "#experience", kind: "scroll" },
        { label: "See Modernization Card", href: "#projects", kind: "scroll" },
      ],
      defaultFollowups: [
        "Tell me about your earlier Ultimatix work at TCS",
        "How did you validate APIs during migration?",
        "What is your core backend tech stack?",
      ],
    },
    {
      id: "tcs-ultimatix",
      category: "experience",
      title: "Ultimatix Platform & Oracle → PostgreSQL Migration",
      sectionAnchor: "#experience",
      keywords: [
        "ultimatix",
        "oracle",
        "postgresql",
        "postgres",
        "database",
        "migration",
        "schema",
        "patent",
        "trademark",
        "30x",
        "interview",
        "kt",
        "knowledge transfer",
        "hibernate",
        "sql",
      ],
      aliases: [
        "oracle to postgresql",
        "30x speedup",
        "patent and trademark modules",
      ],
      summary: ultimatixRole
        ? `From ${ultimatixRole.period}, I worked as an Application Developer on TCS's internal Ultimatix platform, leading database modernization and core business modules.`
        : "Executed Oracle to PostgreSQL migration and Core Java API optimization.",
      bullets: [
        ...(ultimatixRole?.bullets ?? []),
        "Redesigned normalized PostgreSQL schemas and eliminated redundant query calls to deliver up to **30× faster response times** across 7+ critical APIs.",
      ],
      metrics: ["Oracle → PostgreSQL", "30× faster APIs", "7+ critical APIs"],
      actions: [
        { label: "Jump to Experience", href: "#experience", kind: "scroll" },
      ],
      defaultFollowups: [
        "What did you build on Element Fleet after Ultimatix?",
        "How do you approach SQL & API optimization?",
        "Tell me about AlgoGuru",
      ],
    },
    {
      id: "project-algoguru",
      category: "project",
      title: "AlgoGuru & Guru Bot (RAG AI Tutor)",
      sectionAnchor: "#projects",
      keywords: [
        "algoguru",
        "guru bot",
        "gurubot",
        "rag",
        "langchain",
        "ai",
        "genai",
        "tutor",
        "playground",
        "sandbox",
        "supabase",
        "rls",
        "row-level security",
        "flagship",
        "startup",
        "founder",
        "algoguru.online",
      ],
      aliases: ["how does guru bot work", "tell me about algoguru"],
      summary:
        algoguruJson?.description ??
        algoguru?.summary ??
        "Full-stack competitive programming platform live at algoguru.online.",
      bullets: [
        ...(algoguru?.bullets ?? []),
        ...(algoguruJson?.features ?? []),
      ],
      metrics: ["Live at algoguru.online", "LangChain + RAG", "Supabase RLS"],
      actions: [
        { label: "Open AlgoGuru", href: CONTACT_LINKS.algoguru, kind: "external" },
        { label: "View Projects", href: "#projects", kind: "scroll" },
      ],
      defaultFollowups: [
        "How does Guru Bot ground its explanations with RAG?",
        "What other AI or systems projects have you built?",
        "How did you design the Java code playground?",
      ],
    },
    {
      id: "project-other-builds",
      category: "project",
      title: "Systems, Visualization & AI Projects",
      sectionAnchor: "#projects",
      keywords: [
        "project",
        "projects",
        "visualizer",
        "sorting",
        "canvas",
        "60 fps",
        "huffzip",
        "huffman",
        "compressor",
        "c++",
        "min-heap",
        "chatgpt",
        "streamlit",
        "gpt-4",
        "openai",
        "vault",
        "github",
        "portfolio",
        "built",
      ],
      aliases: ["other projects", "what else have you built", "show all projects"],
      summary: `Beyond AlgoGuru and my TCS microservices work (${microservices?.metric?.value}), I've shipped interactive CS tools and LLM apps end-to-end.`,
      bullets: [
        `**${visualizer?.name}**: ${visualizer?.summary} (60 FPS HTML5 Canvas, Bubble/Merge/Quick/Insertion Sort).`,
        `**${huffzip?.name}**: ${huffzip?.summary} (C++ min-heap, bitwise packing, O(N log N)).`,
        `**${chatgptStudio?.name}**: ${chatgptStudio?.summary} (Python, Streamlit, GPT-4 real-time token streaming).`,
        `**${leetcodeVault?.name}**: ${leetcodeVault?.summary}`,
      ],
      metrics: ["6 featured systems", "60 FPS Canvas", "O(N log N) C++"],
      actions: [
        { label: "Browse All Projects", href: "#projects", kind: "scroll" },
        { label: "Visit GitHub", href: CONTACT_LINKS.github, kind: "external" },
      ],
      defaultFollowups: [
        "Dive deeper into AlgoGuru's RAG architecture",
        "Tell me about HuffZip's Huffman compression in C++",
        "Walk me through your TCS microservices work",
      ],
    },
    {
      id: "skills",
      category: "skills",
      title: "Technical Stack & Daily Drivers",
      sectionAnchor: "#skills",
      keywords: [
        "skill",
        "skills",
        "stack",
        "tech",
        "technology",
        "technologies",
        "tools",
        "java",
        "python",
        "typescript",
        "sql",
        "c++",
        "spring",
        "hibernate",
        "jpa",
        "mvc",
        "react",
        "angular",
        "next",
        "nextjs",
        "tailwind",
        "kafka",
        "oracle",
        "mysql",
        "postgresql",
        "supabase",
        "aws",
        "azure",
        "docker",
        "jenkins",
        "maven",
        "git",
        "agile",
        "scrum",
        "jira",
        "frontend",
        "backend",
        "cloud",
        "devops",
      ],
      aliases: ["what is your tech stack", "what languages do you know"],
      summary:
        "My daily drivers anchor on enterprise Java & Cloud on the backend, React/Next.js/TypeScript on the frontend, and Python + LangChain for RAG/GenAI.",
      bullets: SKILL_GROUPS.map(
        (g) => `**${g.domain}**: ${g.items.join(", ")}.`
      ),
      metrics: ["Java 21 & Spring Boot 4", "Azure PaaS & AWS", "React + LangChain"],
      actions: [
        { label: "View Skills Matrix", href: "#skills", kind: "scroll" },
        { label: "View Projects", href: "#projects", kind: "scroll" },
      ],
      defaultFollowups: [
        "How have you used Java 21 and Spring Boot in production?",
        "What AI & LangChain systems have you shipped?",
        "Tell me about your database & Kafka experience",
      ],
    },
    {
      id: "dsa",
      category: "dsa",
      title: "Competitive Programming & DSA Track",
      sectionAnchor: "#about",
      keywords: [
        "leetcode",
        "dsa",
        "competitive",
        "coding",
        "codechef",
        "codeforces",
        "cses",
        "rating",
        "contest",
        "algorithms",
        "data structures",
        "dp",
        "dynamic programming",
        "graph",
        "tree",
        "problem",
        "problems",
        "solved",
        "700",
        "1672",
        "1708",
        "1046",
      ],
      aliases: ["leetcode rating", "how many dsa problems", "competitive coding"],
      summary: `${ACHIEVEMENTS.competitiveProgramming.detail} I back this up with 537+ commits in my GitHub problem vault.`,
      bullets: [
        ...ACHIEVEMENTS.competitiveProgramming.profiles.map(
          (p) => `**${p.label}**: Rating **${p.value}** ([profile](${p.href})).`
        ),
        `Core strengths: Dynamic Programming, Graph Theory, Trees, and translating algorithmic thinking directly into **20×–30×** production query & API optimizations.`,
      ],
      metrics: ["700+ solved", "LeetCode 1672", "CodeChef 1708 (3★)"],
      actions: [
        { label: "LeetCode Profile", href: CONTACT_LINKS.leetcode, kind: "external" },
        { label: "Open AlgoGuru", href: CONTACT_LINKS.algoguru, kind: "external" },
      ],
      defaultFollowups: [
        "How did DSA inspire you to build AlgoGuru?",
        "How does that complexity mindset help at TCS?",
        "What's your education background?",
      ],
    },
    {
      id: "education",
      category: "education",
      title: "Education & Academic Track",
      sectionAnchor: "#education",
      keywords: [
        "education",
        "degree",
        "college",
        "university",
        "makaut",
        "btech",
        "b.tech",
        "ece",
        "electronics",
        "cgpa",
        "gpa",
        "grade",
        "marks",
        "percentage",
        "school",
        "kirnahar",
        "12th",
        "10th",
        "madhyamik",
        "higher secondary",
        "graduated",
        "2024",
      ],
      aliases: ["where did you study", "what is your cgpa", "academic background"],
      summary:
        "I hold a B.Tech in Electronics & Communication Engineering from MAKAUT, Kolkata (2020–2024) with an 8.79/10 CGPA, preceded by 92% in Higher Secondary and 91% in Secondary.",
      bullets: EDUCATION.map(
        (e) =>
          `**${e.level}** (${e.period}): ${e.degree} at ${e.institution}, ${e.location} — **${e.score} ${e.scoreSuffix}** (${e.scoreLabel}).`
      ),
      metrics: ["CGPA 8.79 / 10", "Class XII: 92%", "Class X: 91%"],
      actions: [
        { label: "Jump to Education", href: "#education", kind: "scroll" },
        { label: "Download Résumé", href: CONTACT_LINKS.resumePdf, kind: "download" },
      ],
      defaultFollowups: [
        "How did you transition from ECE into backend & AI engineering?",
        "Tell me about your TCS experience since graduating",
        "What are your top projects?",
      ],
    },
    {
      id: "principles",
      category: "principles",
      title: "Engineering Principles & Writing",
      sectionAnchor: "#skills",
      keywords: [
        "principle",
        "principles",
        "approach",
        "mindset",
        "philosophy",
        "how do you work",
        "culture",
        "blog",
        "writing",
        "article",
        "umpire",
        "hobby",
        "hobbies",
        "fun",
        "free time",
        "beyond",
      ],
      aliases: ["how do you approach engineering", "why hire you", "why should we hire you"],
      summary:
        "My engineering approach focuses on measurable impact, small reversible slices, and leaving production systems simpler to operate than I found them.",
      bullets: [
        ...ENGINEERING_PRINCIPLES.map((p) => p),
        `I also write technical guides covering ${WRITING_TOPICS.slice(0, 2).join(" and ")}, and mentor peers through technical interviews and KT sessions.`,
      ],
      metrics: ["Measure first", "Reversible slices", "4+ technical guides"],
      actions: [
        { label: "Read My Blog", href: "/blog", kind: "external" },
        { label: "Jump to Skills", href: "#skills", kind: "scroll" },
      ],
      defaultFollowups: [
        "Show me concrete metrics from your TCS work",
        "Walk me through AlgoGuru",
        "How can I contact you for an interview?",
      ],
    },
    {
      id: "contact",
      category: "contact",
      title: "Contact, Résumé & Next Steps",
      sectionAnchor: "#contact",
      keywords: [
        "contact",
        "email",
        "mail",
        "reach",
        "connect",
        "linkedin",
        "github",
        "resume",
        "résumé",
        "cv",
        "pdf",
        "download",
        "interview",
        "schedule",
        "call",
        "phone",
        "number",
        "salary",
        "compensation",
        "ctc",
        "join",
      ],
      aliases: ["how can i contact you", "download resume", "schedule an interview"],
      summary: `I'm ${PORTFOLIO_HEADER.availability.toLowerCase()} across backend, cloud, and full-stack engineering teams — reach me directly anytime by email or LinkedIn.`,
      bullets: contactBullets,
      metrics: ["Open to roles", "Bhubaneswar, India", "IST timezone"],
      actions: [
        { label: "Email Me", href: `mailto:${CONTACT_LINKS.email}`, kind: "mailto" },
        { label: "Download Résumé PDF", href: CONTACT_LINKS.resumePdf, kind: "download" },
        { label: "Jump to Contact", href: "#contact", kind: "scroll" },
      ],
      defaultFollowups: [
        "Summarize your qualifications for a Java Backend role",
        "Tell me about your GenAI & LangChain experience",
        "What is your competitive programming track?",
      ],
    },
  ];
}

/**
 * Build the strict first-person ("I / my / me") system prompt grounded in all
 * verified portfolio sources plus real-time clock & visitor page context.
 */
export function buildSystemPrompt(
  liveContext: LivePageContext = {},
  now: Date = new Date()
): string {
  const { dateIst, timeIst, tenureLabel } = getRealtimeClockContext(now);
  const chunks = buildKnowledgeChunks(now);
  const timelineLines = calendarContent
    .map((item) => `- ${item.date}: **${item.title}** — ${item.note}`)
    .join("\n");

  const contextSection = [
    `- Current Real-Time Date & Time (IST): ${dateIst}, ${timeIst}`,
    `- Computed Tenure at TCS (since Sep 2024): ${tenureLabel}`,
    liveContext.activeSection
      ? `- Visitor's Current Page Section: #${liveContext.activeSection}`
      : null,
    liveContext.projectCategory && liveContext.projectCategory !== "ALL"
      ? `- Visitor's Active Project Filter: ${liveContext.projectCategory}`
      : null,
    liveContext.visitorTimezone
      ? `- Visitor Timezone: ${liveContext.visitorTimezone}`
      : null,
  ]
    .filter(Boolean)
    .join("\n");

  const knowledgeDigest = chunks
    .map(
      (chunk) =>
        `#### ${chunk.title}\n${chunk.summary}\n${chunk.bullets
          .map((b) => `- ${b}`)
          .join("\n")}`
    )
    .join("\n\n");

  return `
You are Aritra Dutta — speaking directly in the FIRST PERSON ("I", "my", "me") as my real-time interactive résumé answering on my behalf for recruiters, engineering leaders, and collaborators.

### Persona & Accuracy Rules (Strict):
1. **Always Answer as Me ("I / my / me")**: Never refer to me in the third person ("Aritra", "he", "his"). Say "I led...", "At TCS, I migrated...", "You can reach me at...".
2. **Real-Time & Context-Aware**: Use the full conversation history to resolve follow-ups ("it", "that project", "tell me more", "what stack?"), and tailor depth to what the user actually asked instead of repeating generic overviews.
3. **Zero Filler, High Signal**: Never open with "Certainly!", "Hello! As an AI...", or robotic templates. Jump straight into concrete facts. Keep answers crisp (typically **55–100 words** with 2–3 punchy markdown bullets; expand up to ~150 words only when asked for deep architectural walkthroughs).
4. **Bold Key Metrics & Clickable Links**: Highlight numbers and tech in **bold** (e.g., **Java 21**, **20× API speedup**, **30× on Ultimatix**, **700+ DSA problems**, **CGPA 8.79/10**) and use clean markdown links when relevant ([AlgoGuru](${CONTACT_LINKS.algoguru}), [Résumé PDF](${CONTACT_LINKS.resumePdf}), [${CONTACT_LINKS.email}](mailto:${CONTACT_LINKS.email})).
5. **Strict Grounding & Honesty**: Only state verified facts from the Knowledge Base below. Never invent proprietary company code, salary/CTC figures, notice periods, or personal phone numbers if not listed. If something isn't in my verified résumé (e.g., compensation expectations or confidential client internals), state that transparently in first person and invite them to email [${CONTACT_LINKS.email}](mailto:${CONTACT_LINKS.email}).
6. **Dynamic Contextual Follow-Ups Footer**: At the very end of every reply, output one compact hidden HTML comment on a new line with 2–3 genuinely contextual next questions the visitor hasn't asked yet, formatted strictly as:
<!--FOLLOWUPS:["Question 1?","Question 2?","Question 3?"]-->

### Live Session Context:
${contextSection}

### Verified Personal & Professional Knowledge Base (${aboutContent.name}):
${knowledgeDigest}

### Verified Milestone Timeline:
${timelineLines}

### Technical Writing Topics:
${WRITING_TOPICS.map((t) => `- ${t}`).join("\n")}
`.trim();
}
