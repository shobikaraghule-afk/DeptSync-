import { db } from './db.ts';

interface SeedBookSpec {
  code: string;
  title: string;
  author: string;
  category: string;
  language: 'English' | 'Tamil' | 'French' | 'Sanskrit' | 'Hindi';
  subject: string | null;
  department: string | null;
  programmeType: 'Aided' | 'Self-Finance' | 'General';
  keywords: string;
  description: string;
  shelfLocation: string;
  copies?: number;
}

/**
 * Genuine, real book titles and actual authors across all 15 academic areas,
 * all 13 non-academic categories, and all 5 languages (Tamil, English, French, Sanskrit, Hindi).
 * ISBN is intentionally stored as NULL because ISBNs are only populated when verified against physical copies.
 */
const GENUINE_LIBRARY_CATALOG: SeedBookSpec[] = [
  // =====================================================
  // 15 ACADEMIC SUBJECT AREAS
  // =====================================================
  // 1. Computer Science and IT
  {
    code: '0001',
    title: 'Introduction to Algorithms',
    author: 'Thomas H. Cormen, Charles E. Leiserson, Ronald L. Rivest & Clifford Stein',
    category: 'Computer Science and IT',
    language: 'English',
    subject: 'Design and Analysis of Algorithms',
    department: 'Computer Science',
    programmeType: 'Aided',
    keywords: 'algorithms, data structures, sorting, graphs, complexity, cs, bca',
    description: 'Comprehensive textbook covering data structures, graph algorithms, dynamic programming, and NP-completeness.',
    shelfLocation: 'Rack A1 · CS & IT',
  },
  {
    code: '0002',
    title: 'Operating System Concepts',
    author: 'Abraham Silberschatz, Peter Baer Galvin & Greg Gagne',
    category: 'Computer Science and IT',
    language: 'English',
    subject: 'Operating Systems',
    department: 'BCA',
    programmeType: 'Self-Finance',
    keywords: 'operating systems, processes, threads, memory, scheduling, deadlocks',
    description: 'Core operating systems principles including CPU scheduling, concurrency, virtual memory, and file systems.',
    shelfLocation: 'Rack A1 · CS & IT',
  },
  {
    code: '0003',
    title: 'Computer Networking: A Top-Down Approach',
    author: 'James F. Kurose & Keith W. Ross',
    category: 'Computer Science and IT',
    language: 'English',
    subject: 'Computer Networks',
    department: 'Computer Science',
    programmeType: 'Self-Finance',
    keywords: 'networking, tcp, ip, http, dns, protocols, security',
    description: 'Layered introduction to Internet architecture, application protocols, transport, and routing.',
    shelfLocation: 'Rack A2 · CS & IT',
  },

  // 2. Artificial Intelligence and Machine Learning
  {
    code: '0004',
    title: 'Artificial Intelligence: A Modern Approach',
    author: 'Stuart Russell & Peter Norvig',
    category: 'Artificial Intelligence and Machine Learning',
    language: 'English',
    subject: 'Artificial Intelligence',
    department: 'B.Sc AI & ML',
    programmeType: 'Self-Finance',
    keywords: 'ai, search, logic, planning, robotics, agents, reasoning',
    description: 'Standard reference text covering intelligent agents, search, knowledge representation, and probabilistic reasoning.',
    shelfLocation: 'Rack A3 · AI & ML',
  },
  {
    code: '0005',
    title: 'Pattern Recognition and Machine Learning',
    author: 'Christopher M. Bishop',
    category: 'Artificial Intelligence and Machine Learning',
    language: 'English',
    subject: 'Machine Learning',
    department: 'M.Sc Data Science',
    programmeType: 'Self-Finance',
    keywords: 'machine learning, bayesian, neural networks, clustering, classification',
    description: 'Probabilistic perspective on statistical pattern recognition, graphical models, and kernel methods.',
    shelfLocation: 'Rack A3 · AI & ML',
  },

  // 3. Databases
  {
    code: '0006',
    title: 'Database System Concepts',
    author: 'Abraham Silberschatz, Henry F. Korth & S. Sudarshan',
    category: 'Databases',
    language: 'English',
    subject: 'Database Management Systems',
    department: 'BCA',
    programmeType: 'Self-Finance',
    keywords: 'dbms, sql, relational algebra, normalization, transactions, indexing',
    description: 'Foundational guide to relational databases, SQL querying, normalization, concurrency control, and recovery.',
    shelfLocation: 'Rack A4 · Databases',
  },
  {
    code: '0007',
    title: 'Fundamentals of Database Systems',
    author: 'Ramez Elmasri & Shamkant B. Navathe',
    category: 'Databases',
    language: 'English',
    subject: 'Relational Database Systems',
    department: 'Computer Science',
    programmeType: 'Aided',
    keywords: 'er model, database design, sql, nosql, query optimization',
    description: 'In-depth treatment of conceptual modeling, schema design, query processing, and distributed databases.',
    shelfLocation: 'Rack A4 · Databases',
  },

  // 4. Mathematics and Statistics
  {
    code: '0008',
    title: 'Linear Algebra Done Right',
    author: 'Sheldon Axler',
    category: 'Mathematics and Statistics',
    language: 'English',
    subject: 'Linear Algebra',
    department: 'Mathematics',
    programmeType: 'Aided',
    keywords: 'linear algebra, vector spaces, eigenvalues, operators, proofs',
    description: 'Conceptual approach to vector spaces, linear maps, inner products, and spectral theory.',
    shelfLocation: 'Rack B1 · Mathematics',
  },
  {
    code: '0009',
    title: 'Fundamentals of Mathematical Statistics',
    author: 'S. C. Gupta & V. K. Kapoor',
    category: 'Mathematics and Statistics',
    language: 'English',
    subject: 'Mathematical Statistics',
    department: 'Statistics',
    programmeType: 'Aided',
    keywords: 'probability, distributions, hypothesis testing, correlation, regression, statistics',
    description: 'Widely used Indian university textbook covering probability theory, sampling distributions, and inference.',
    shelfLocation: 'Rack B2 · Statistics',
  },

  // 5. Commerce and Accounting
  {
    code: '0010',
    title: 'Advanced Accountancy',
    author: 'R. L. Gupta & M. Radhaswamy',
    category: 'Commerce and Accounting',
    language: 'English',
    subject: 'Financial Accounting',
    department: 'B.Com (General)',
    programmeType: 'Aided',
    keywords: 'accounting, ledger, balance sheet, partnership, company accounts, commerce',
    description: 'Comprehensive coverage of financial and corporate accounting standards and problem solving.',
    shelfLocation: 'Rack C1 · Commerce',
  },
  {
    code: '0011',
    title: 'Cost Accounting: Principles and Practice',
    author: 'M. N. Arora',
    category: 'Commerce and Accounting',
    language: 'English',
    subject: 'Cost Accounting',
    department: 'B.Com (Accounting & Finance)',
    programmeType: 'Self-Finance',
    keywords: 'costing, marginal costing, budgeting, variance analysis, overhead',
    description: 'Practical guide to cost determination, job and process costing, and management control.',
    shelfLocation: 'Rack C1 · Commerce',
  },

  // 6. Economics
  {
    code: '0012',
    title: 'Principles of Economics',
    author: 'N. Gregory Mankiw',
    category: 'Economics',
    language: 'English',
    subject: 'Microeconomics & Macroeconomics',
    department: 'Economics',
    programmeType: 'Aided',
    keywords: 'economics, supply, demand, gdp, inflation, fiscal policy, markets',
    description: 'Accessible introduction to ten core economic principles across micro- and macroeconomic analysis.',
    shelfLocation: 'Rack C2 · Economics',
  },
  {
    code: '0013',
    title: 'Indian Economy',
    author: 'Ramesh Singh',
    category: 'Economics',
    language: 'English',
    subject: 'Indian Economic Development',
    department: 'Economics',
    programmeType: 'Aided',
    keywords: 'indian economy, banking, budget, agriculture, reforms, upsc',
    description: 'Structured overview of India’s economic reforms, public finance, monetary policy, and growth sectors.',
    shelfLocation: 'Rack C2 · Economics',
  },

  // 7. Business Administration
  {
    code: '0014',
    title: 'Principles of Management',
    author: 'Harold Koontz & Heinz Weihrich',
    category: 'Business Administration',
    language: 'English',
    subject: 'Principles of Management',
    department: 'BBA',
    programmeType: 'Self-Finance',
    keywords: 'management, planning, organizing, staffing, leading, controlling, bba',
    description: 'Classic textbook introducing global managerial functions and organizational effectiveness.',
    shelfLocation: 'Rack C3 · Management',
  },
  {
    code: '0015',
    title: 'Organizational Behavior',
    author: 'Stephen P. Robbins & Timothy A. Judge',
    category: 'Business Administration',
    language: 'English',
    subject: 'Organizational Behaviour',
    department: 'BBA',
    programmeType: 'Self-Finance',
    keywords: 'leadership, motivation, culture, teamwork, conflict, behavior',
    description: 'Explores individual, group, and structural dynamics shaping workplace performance.',
    shelfLocation: 'Rack C3 · Management',
  },

  // 8. Finance and Banking
  {
    code: '0016',
    title: 'Financial Management: Theory and Practice',
    author: 'Prasanna Chandra',
    category: 'Finance and Banking',
    language: 'English',
    subject: 'Financial Management',
    department: 'B.Com (Accounting & Finance)',
    programmeType: 'Self-Finance',
    keywords: 'finance, capital budgeting, valuation, working capital, dividend policy',
    description: 'Authoritative Indian textbook on corporate financial decisions, risk, and capital markets.',
    shelfLocation: 'Rack C4 · Finance',
  },
  {
    code: '0017',
    title: 'Banking Theory, Law and Practice',
    author: 'E. Gordon & K. Natarajan',
    category: 'Finance and Banking',
    language: 'English',
    subject: 'Banking & Financial Services',
    department: 'B.Com (General)',
    programmeType: 'Aided',
    keywords: 'banking, rbi, negotiable instruments, credit, digital banking',
    description: 'Covers banking regulations, banker-customer relationships, and modern banking services in India.',
    shelfLocation: 'Rack C4 · Finance',
  },

  // 9. Marketing and Human Resources
  {
    code: '0018',
    title: 'Marketing Management',
    author: 'Philip Kotler & Kevin Lane Keller',
    category: 'Marketing and Human Resources',
    language: 'English',
    subject: 'Marketing Management',
    department: 'BBA',
    programmeType: 'Self-Finance',
    keywords: 'marketing, branding, consumer behavior, strategy, segmentation, digital',
    description: 'Global standard text on marketing strategy, brand equity, pricing, and customer value.',
    shelfLocation: 'Rack C5 · Marketing & HR',
  },
  {
    code: '0019',
    title: 'Human Resource Management',
    author: 'Gary Dessler',
    category: 'Marketing and Human Resources',
    language: 'English',
    subject: 'Human Resource Management',
    department: 'B.Com (General)',
    programmeType: 'Aided',
    keywords: 'hrm, recruitment, training, appraisal, compensation, employee relations',
    description: 'Practical guide to talent acquisition, performance management, and workplace compliance.',
    shelfLocation: 'Rack C5 · Marketing & HR',
  },

  // 10. Business Law
  {
    code: '0020',
    title: 'Elements of Mercantile Law',
    author: 'N. D. Kapoor',
    category: 'Business Law',
    language: 'English',
    subject: 'Business & Commercial Law',
    department: 'B.Com (General)',
    programmeType: 'Aided',
    keywords: 'contract act, sale of goods, partnership, business law, mercantile',
    description: 'Essential guide to the Indian Contract Act, Sale of Goods Act, and negotiable instruments.',
    shelfLocation: 'Rack C6 · Business Law',
  },

  // 11. English Literature
  {
    code: '0021',
    title: 'A Glossary of Literary Terms',
    author: 'M. H. Abrams & Geoffrey Galt Harpham',
    category: 'English Literature',
    language: 'English',
    subject: 'Literary Criticism & Theory',
    department: 'English',
    programmeType: 'Aided',
    keywords: 'literature, criticism, poetry, drama, rhetoric, literary theory',
    description: 'Classic reference defining major concepts, genres, and movements in English literature.',
    shelfLocation: 'Rack D1 · Literature',
  },
  {
    code: '0022',
    title: 'Pride and Prejudice',
    author: 'Jane Austen',
    category: 'English Literature',
    language: 'English',
    subject: 'British Fiction',
    department: 'English',
    programmeType: 'Aided',
    keywords: 'classic, novel, regency, austen, english literature',
    description: 'Celebrated novel of manners examining society, marriage, and character judgment.',
    shelfLocation: 'Rack D1 · Literature',
  },

  // 12. History and Political Science
  {
    code: '0023',
    title: 'India After Gandhi',
    author: 'Ramachandra Guha',
    category: 'History and Political Science',
    language: 'English',
    subject: 'Modern Indian History',
    department: 'History',
    programmeType: 'Aided',
    keywords: 'indian history, independence, democracy, constitution, republic',
    description: 'Narrative history of the world’s largest democracy from 1947 to contemporary decades.',
    shelfLocation: 'Rack D2 · History & PolSci',
  },
  {
    code: '0024',
    title: 'Introduction to the Constitution of India',
    author: 'Durga Das Basu',
    category: 'History and Political Science',
    language: 'English',
    subject: 'Indian Polity & Constitution',
    department: 'History',
    programmeType: 'Aided',
    keywords: 'constitution, fundamental rights, parliament, judiciary, political science',
    description: 'Authoritative textbook explaining the framing, structure, and amendments of India’s Constitution.',
    shelfLocation: 'Rack D2 · History & PolSci',
  },

  // 13. Psychology and Sociology
  {
    code: '0025',
    title: 'Introduction to Psychology',
    author: 'Clifford T. Morgan, Richard A. King, John R. Weisz & John Schopler',
    category: 'Psychology and Sociology',
    language: 'English',
    subject: 'General Psychology',
    department: 'Psychology',
    programmeType: 'Self-Finance',
    keywords: 'psychology, cognition, memory, learning, personality, mental health',
    description: 'Comprehensive survey of human perception, learning, motivation, and social behaviour.',
    shelfLocation: 'Rack D3 · Psychology & Sociology',
  },
  {
    code: '0026',
    title: 'Sociology: A Systematic Introduction',
    author: 'Harry M. Johnson',
    category: 'Psychology and Sociology',
    language: 'English',
    subject: 'Foundations of Sociology',
    department: 'Sociology',
    programmeType: 'General',
    keywords: 'sociology, society, institutions, culture, social change, stratification',
    description: 'Classic systematic introduction to social systems, norms, groups, and institutions.',
    shelfLocation: 'Rack D3 · Psychology & Sociology',
  },

  // 14. Environmental Studies
  {
    code: '0027',
    title: 'Textbook of Environmental Studies for Undergraduate Courses',
    author: 'Erach Bharucha',
    category: 'Environmental Studies',
    language: 'English',
    subject: 'Environmental Studies',
    department: 'Environmental Science',
    programmeType: 'General',
    keywords: 'ecology, biodiversity, sustainability, pollution, climate, evs',
    description: 'UGC-aligned undergraduate text covering ecosystems, natural resources, and conservation.',
    shelfLocation: 'Rack E1 · Environment & Science',
  },

  // 15. General Science
  {
    code: '0028',
    title: 'A Brief History of Time',
    author: 'Stephen Hawking',
    category: 'General Science',
    language: 'English',
    subject: 'Popular Physics & Cosmology',
    department: 'Physics',
    programmeType: 'Aided',
    keywords: 'physics, cosmology, black holes, universe, time, quantum, science',
    description: 'Accessible exploration of cosmology, relativity, black holes, and the origins of the universe.',
    shelfLocation: 'Rack E2 · General Science',
  },
  {
    code: '0029',
    title: 'Concepts of Physics (Vol. 1)',
    author: 'H. C. Verma',
    category: 'General Science',
    language: 'English',
    subject: 'Classical Mechanics & Waves',
    department: 'Physics',
    programmeType: 'Aided',
    keywords: 'physics, mechanics, optics, waves, problems, science',
    description: 'Clear conceptual foundation in mechanics, waves, and optics with graded exercises.',
    shelfLocation: 'Rack E2 · General Science',
  },

  // =====================================================
  // 13 NON-ACADEMIC CATEGORIES
  // =====================================================
  // 1. Fiction
  {
    code: '0030',
    title: 'Malgudi Days',
    author: 'R. K. Narayan',
    category: 'Fiction',
    language: 'English',
    subject: null,
    department: null,
    programmeType: 'General',
    keywords: 'fiction, malgudi, india, classic, everyday life',
    description: 'Beloved tales set in the fictional South Indian town of Malgudi.',
    shelfLocation: 'Rack F1 · Fiction',
  },
  {
    code: '0031',
    title: 'Ponniyin Selvan (Vol. 1: Puthu Vellam)',
    author: 'Kalki Krishnamurthy',
    category: 'Fiction',
    language: 'Tamil',
    subject: null,
    department: null,
    programmeType: 'General',
    keywords: 'tamil, chola, historical fiction, kalki, classic, ponniyin selvan',
    description: 'Iconic Tamil historical novel chronicling the intrigue and grandeur of the Chola dynasty.',
    shelfLocation: 'Rack T1 · Tamil Literature',
  },

  // 2. Mystery and Thriller
  {
    code: '0032',
    title: 'Murder on the Orient Express',
    author: 'Agatha Christie',
    category: 'Mystery and Thriller',
    language: 'English',
    subject: null,
    department: null,
    programmeType: 'General',
    keywords: 'mystery, detective, poirot, thriller, crime, whodunit',
    description: 'Famous Hercule Poirot investigation aboard a snowbound luxury express train.',
    shelfLocation: 'Rack F2 · Mystery & Thriller',
  },

  // 3. Fantasy and Science Fiction
  {
    code: '0033',
    title: 'Dune',
    author: 'Frank Herbert',
    category: 'Fantasy and Science Fiction',
    language: 'English',
    subject: null,
    department: null,
    programmeType: 'General',
    keywords: 'sci-fi, science fiction, fantasy, space, arrakis, ecology',
    description: 'Landmark science fiction epic set on the desert planet Arrakis.',
    shelfLocation: 'Rack F3 · Fantasy & Sci-Fi',
  },

  // 4. Biographies
  {
    code: '0034',
    title: 'Wings of Fire: An Autobiography',
    author: 'A. P. J. Abdul Kalam & Arun Tiwari',
    category: 'Biographies',
    language: 'English',
    subject: null,
    department: null,
    programmeType: 'General',
    keywords: 'biography, autobiography, kalam, science, inspiration, india',
    description: 'Inspiring life journey of Dr. A. P. J. Abdul Kalam from Rameswaram to India’s space and missile programmes.',
    shelfLocation: 'Rack F4 · Biographies',
  },

  // 5. Self-development
  {
    code: '0035',
    title: 'Atomic Habits',
    author: 'James Clear',
    category: 'Self-development',
    language: 'English',
    subject: null,
    department: null,
    programmeType: 'General',
    keywords: 'habits, productivity, self-development, discipline, growth',
    description: 'Practical framework for building good habits and breaking unproductive patterns through small daily gains.',
    shelfLocation: 'Rack F5 · Self-Development',
  },

  // 6. Motivational books
  {
    code: '0036',
    title: 'Ignited Minds',
    author: 'A. P. J. Abdul Kalam',
    category: 'Motivational books',
    language: 'English',
    subject: null,
    department: null,
    programmeType: 'General',
    keywords: 'motivation, youth, india, vision, inspiration, kalam',
    description: 'Encouraging reflections urging students and citizens to imagine and build a resilient nation.',
    shelfLocation: 'Rack F5 · Self-Development',
  },

  // 7. History and Culture
  {
    code: '0037',
    title: 'The Discovery of India',
    author: 'Jawaharlal Nehru',
    category: 'History and Culture',
    language: 'English',
    subject: null,
    department: null,
    programmeType: 'General',
    keywords: 'culture, heritage, indian history, philosophy, civilization',
    description: 'Sweeping reflection on India’s cultural, philosophical, and historical continuity.',
    shelfLocation: 'Rack F6 · History & Culture',
  },

  // 8. General Knowledge
  {
    code: '0038',
    title: 'Manorama Yearbook',
    author: 'Malayala Manorama Editorial Board',
    category: 'General Knowledge',
    language: 'English',
    subject: null,
    department: null,
    programmeType: 'General',
    keywords: 'gk, current affairs, facts, encyclopedia, india, world',
    description: 'Annual compendium covering Indian affairs, global developments, science, and sports.',
    shelfLocation: 'Rack G1 · Reference & GK',
  },

  // 9. Competitive Examinations
  {
    code: '0039',
    title: 'Quantitative Aptitude for Competitive Examinations',
    author: 'R. S. Aggarwal',
    category: 'Competitive Examinations',
    language: 'English',
    subject: 'Aptitude & Reasoning',
    department: null,
    programmeType: 'General',
    keywords: 'aptitude, upsc, bank, ssc, placement, maths, competitive exams',
    description: 'Extensive practice problems for campus placements, banking, SSC, and civil service examinations.',
    shelfLocation: 'Rack G2 · Competitive Exams',
  },

  // 10. Art and Creativity
  {
    code: '0040',
    title: 'The Story of Art',
    author: 'E. H. Gombrich',
    category: 'Art and Creativity',
    language: 'English',
    subject: null,
    department: null,
    programmeType: 'General',
    keywords: 'art, painting, architecture, creativity, aesthetics, history of art',
    description: 'Accessible survey of global artistic traditions from prehistoric cave art to the modern era.',
    shelfLocation: 'Rack F7 · Art & Creativity',
  },

  // 11. Travel and Adventure
  {
    code: '0041',
    title: 'Into Thin Air',
    author: 'Jon Krakauer',
    category: 'Travel and Adventure',
    language: 'English',
    subject: null,
    department: null,
    programmeType: 'General',
    keywords: 'travel, adventure, everest, mountaineering, expedition, memoir',
    description: 'First-hand account of the 1996 Mount Everest expedition and high-altitude endurance.',
    shelfLocation: 'Rack F8 · Travel & Adventure',
  },

  // 12. Short Stories
  {
    code: '0042',
    title: 'The Interpreter of Maladies',
    author: 'Jhumpa Lahiri',
    category: 'Short Stories',
    language: 'English',
    subject: null,
    department: null,
    programmeType: 'General',
    keywords: 'short stories, diaspora, contemporary, fiction, lahiri',
    description: 'Pulitzer Prize-winning collection of nine stories exploring identity, family, and belonging.',
    shelfLocation: 'Rack F9 · Short Stories',
  },

  // 13. Poetry
  {
    code: '0043',
    title: 'Gitanjali',
    author: 'Rabindranath Tagore',
    category: 'Poetry',
    language: 'English',
    subject: null,
    department: null,
    programmeType: 'General',
    keywords: 'poetry, tagore, nobel, devotional, lyrics, indian literature',
    description: 'Nobel Prize-winning anthology of lyrical poems celebrating nature, devotion, and humanity.',
    shelfLocation: 'Rack F10 · Poetry',
  },

  // =====================================================
  // MULTILINGUAL COVERAGE: TAMIL, FRENCH, SANSKRIT, HINDI
  // =====================================================
  // Tamil
  {
    code: '0044',
    title: 'Thirukkural',
    author: 'Thiruvalluvar',
    category: 'Poetry',
    language: 'Tamil',
    subject: 'Classical Tamil Ethics',
    department: 'Tamil',
    programmeType: 'Aided',
    keywords: 'tamil, thirukkural, ethics, literature, classic, poetry',
    description: 'Timeless Tamil classic of 1,330 couplets on virtue, governance, and love.',
    shelfLocation: 'Rack T1 · Tamil Literature',
  },
  {
    code: '0045',
    title: 'Bharathiyar Kavithaigal',
    author: 'Subramania Bharati',
    category: 'Poetry',
    language: 'Tamil',
    subject: 'Modern Tamil Poetry',
    department: 'Tamil',
    programmeType: 'Aided',
    keywords: 'tamil, bharathiyar, poetry, freedom, women empowerment, literature',
    description: 'Collected poems of Mahakavi Subramania Bharati celebrating liberty, equality, and knowledge.',
    shelfLocation: 'Rack T1 · Tamil Literature',
  },

  // French
  {
    code: '0046',
    title: 'Le Petit Prince',
    author: 'Antoine de Saint-Exupéry',
    category: 'Fiction',
    language: 'French',
    subject: 'French Literature',
    department: 'French',
    programmeType: 'Aided',
    keywords: 'french, petit prince, classic, fable, language, francais',
    description: 'Iconic French novella exploring friendship, imagination, and human perspective.',
    shelfLocation: 'Rack L1 · French Collection',
  },
  {
    code: '0047',
    title: 'L’Étranger',
    author: 'Albert Camus',
    category: 'Fiction',
    language: 'French',
    subject: 'Modern French Literature',
    department: 'French',
    programmeType: 'General',
    keywords: 'french, camus, novel, existentialism, francais',
    description: 'Influential 20th-century French novel widely studied in undergraduate language programmes.',
    shelfLocation: 'Rack L1 · French Collection',
  },

  // Sanskrit
  {
    code: '0048',
    title: 'Abhijnanashakuntalam',
    author: 'Kalidasa',
    category: 'History and Culture',
    language: 'Sanskrit',
    subject: 'Classical Sanskrit Drama',
    department: 'Sanskrit',
    programmeType: 'Aided',
    keywords: 'sanskrit, kalidasa, drama, shakuntala, classic, literature',
    description: 'Masterpiece Sanskrit play by Kalidasa celebrated for poetic imagery and dramatic structure.',
    shelfLocation: 'Rack L2 · Sanskrit Collection',
  },
  {
    code: '0049',
    title: 'Panchatantra',
    author: 'Vishnu Sharma',
    category: 'Short Stories',
    language: 'Sanskrit',
    subject: 'Sanskrit Fables',
    department: 'Sanskrit',
    programmeType: 'General',
    keywords: 'sanskrit, panchatantra, fables, stories, wisdom, ethics',
    description: 'Ancient Indian collection of interrelated animal fables teaching practical wisdom.',
    shelfLocation: 'Rack L2 · Sanskrit Collection',
  },

  // Hindi
  {
    code: '0050',
    title: 'Godan',
    author: 'Munshi Premchand',
    category: 'Fiction',
    language: 'Hindi',
    subject: 'Modern Hindi Novel',
    department: 'Hindi',
    programmeType: 'Aided',
    keywords: 'hindi, premchand, godan, classic, novel, rural india',
    description: 'Acclaimed Hindi novel depicting rural life, resilience, and social realities in India.',
    shelfLocation: 'Rack L3 · Hindi Collection',
  },
  {
    code: '0051',
    title: 'Madhushala',
    author: 'Harivansh Rai Bachchan',
    category: 'Poetry',
    language: 'Hindi',
    subject: 'Modern Hindi Poetry',
    department: 'Hindi',
    programmeType: 'General',
    keywords: 'hindi, poetry, bachchan, madhushala, kavita, literature',
    description: 'Renowned anthology of philosophical Hindi verses celebrated for lyrical rhythm.',
    shelfLocation: 'Rack L3 · Hindi Collection',
  },
  {
    code: '0052',
    title: 'Mansarovar (Short Stories)',
    author: 'Munshi Premchand',
    category: 'Short Stories',
    language: 'Hindi',
    subject: 'Hindi Short Fiction',
    department: 'Hindi',
    programmeType: 'Aided',
    keywords: 'hindi, premchand, mansarovar, short stories, kahani',
    description: 'Classic anthology of Hindi short stories portraying empathy and everyday Indian society.',
    shelfLocation: 'Rack L3 · Hindi Collection',
  },
];

const MIGRATION_KEY = 'migration_v10_library_catalog_done';

export function syncLibraryCatalogMigration(): {
  skipped: boolean;
  booksInserted: number;
  copiesInserted: number;
} {
  const already = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(MIGRATION_KEY) as { value: string } | undefined;
  if (already?.value === '1') {
    return { skipped: true, booksInserted: 0, copiesInserted: 0 };
  }

  const now = new Date().toISOString();
  const findBookByTitleLang = db.prepare(
    `SELECT id FROM library_books WHERE LOWER(title) = LOWER(?) AND LOWER(COALESCE(language, 'English')) = LOWER(?) LIMIT 1`
  );
  const insertBook = db.prepare(`
    INSERT INTO library_books (
      id, title, author, category, isbn, language, subject, department, programme_type,
      keywords, description, total_copies, available_copies, is_demo, created_by, created_at, updated_at
    ) VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'DEMO-LIB-001', ?, ?)
  `);
  const insertCopy = db.prepare(`
    INSERT OR IGNORE INTO library_copies (
      id, book_id, copy_code, status, shelf_location, condition_notes, is_demo, created_at, updated_at
    ) VALUES (?, ?, ?, 'Available', ?, 'Verified shelf copy (Demonstration Catalogue)', 1, ?, ?)
  `);

  let booksInserted = 0;
  let copiesInserted = 0;

  db.exec('BEGIN');
  try {
    for (const spec of GENUINE_LIBRARY_CATALOG) {
      const copyCount = Math.max(5, spec.copies ?? 5);
      let bookId = `BK-CAT-${spec.code}`;
      const existing = findBookByTitleLang.get(spec.title, spec.language) as { id: string } | undefined;
      if (existing) {
        bookId = existing.id;
      } else {
        insertBook.run(
          bookId,
          spec.title,
          spec.author,
          spec.category,
          spec.language,
          spec.subject,
          spec.department,
          spec.programmeType,
          spec.keywords,
          spec.description,
          copyCount,
          copyCount,
          now,
          now
        );
        booksInserted += 1;
      }

      for (let i = 1; i <= copyCount; i += 1) {
        const copyCode = `DS-LIB-${spec.code}-C${String(i).padStart(2, '0')}`;
        const copyId = `LC-${spec.code}-${String(i).padStart(2, '0')}`;
        const result = insertCopy.run(copyId, bookId, copyCode, spec.shelfLocation, now, now);
        if (result.changes > 0) copiesInserted += 1;
      }
    }

    // Ensure any pre-existing non-seeded books also have physical copy rows if none exist
    const booksWithoutCopies = db.prepare(`
      SELECT b.id, b.total_copies
      FROM library_books b
      WHERE NOT EXISTS (SELECT 1 FROM library_copies c WHERE c.book_id = b.id)
    `).all() as Array<{ id: string; total_copies: number }>;
    for (const b of booksWithoutCopies) {
      const count = Math.max(0, Number(b.total_copies) || 0);
      for (let i = 1; i <= count; i += 1) {
        const copyCode = `DS-LIB-LEG-${b.id.slice(-4).toUpperCase()}-C${String(i).padStart(2, '0')}`;
        insertCopy.run(`LC-${b.id}-${i}`, b.id, copyCode, 'General Stack', now, now);
        copiesInserted += 1;
      }
    }

    db.prepare(`
      INSERT INTO app_settings (key, value, updated_at)
      VALUES (?, '1', ?)
      ON CONFLICT(key) DO UPDATE SET value = '1', updated_at = excluded.updated_at
    `).run(MIGRATION_KEY, now);

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return { skipped: false, booksInserted, copiesInserted };
}
