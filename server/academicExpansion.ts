import { db } from './db.ts';
import { hashPassword } from './auth.ts';
import {
  ACADEMIC_CATEGORIES,
  PROGRAMMES_BY_CATEGORY,
  normalizeProgrammeKey,
  type AcademicCategory,
} from '../src/shared/types.ts';
import {
  DEFAULT_BCA_SECTIONS,
  DEFAULT_BCA_SUBJECTS,
  formatStoredClassSection,
  makeProgrammeConfigKey,
} from '../src/shared/academicConfig.ts';
import {
  DAY_ORDERS,
  getProgrammeStructure,
  getSemesterCycle,
  getShiftForCategory,
  parseTimeToMinutes,
} from '../src/shared/timetableRules.ts';

// 240+ distinct Indian female first names × 140+ distinct surnames = 33,600+ unique combinations
const FIRST_NAMES = [
  'Aadhya', 'Aaradhya', 'Aarti', 'Abhinaya', 'Abirami', 'Aditi', 'Ahalya', 'Aishwarya', 'Akshaya', 'Alamelu',
  'Amrutha', 'Anagha', 'Ananya', 'Anitha', 'Anjali', 'Anjana', 'Ankitha', 'Annapurna', 'Anshika', 'Anupama',
  'Anusha', 'Aparna', 'Apoorva', 'Archana', 'Arundhati', 'Ashika', 'Ashwini', 'Athira', 'Avani', 'Bala',
  'Banupriya', 'Bhagyalakshmi', 'Bhavana', 'Bhavani', 'Bhoomika', 'Brinda', 'Chaitanya', 'Chandini', 'Charulatha', 'Chitra',
  'Damayanti', 'Darshana', 'Deepa', 'Deepika', 'Deepti', 'Devasena', 'Devika', 'Dhanashree', 'Dharani', 'Dhivya',
  'Divyashree', 'Durga', 'Eashwari', 'Esha', 'Gayathri', 'Geetha', 'Geethanjali', 'Gomathi', 'Gopika', 'Gowri',
  'Guna', 'Hansika', 'Harini', 'Haritha', 'Harshini', 'Harshitha', 'Hema', 'Hemalatha', 'Ilakiya', 'Indhumathi',
  'Indira', 'Ishita', 'Ishwarya', 'Janaki', 'Janani', 'Jayalakshmi', 'Jayashree', 'Jeevitha', 'Jenifer', 'Jothi',
  'Jyothi', 'Kala', 'Kalaivani', 'Kalpana', 'Kalyani', 'Kamakshi', 'Kamala', 'Kanmani', 'Karthika', 'Kasturi',
  'Kausalya', 'Kaveri', 'Kavitha', 'Kavya', 'Keerthana', 'Keerthi', 'Kirthika', 'Komal', 'Krupa', 'Krithika',
  'Lakshmi', 'Lalitha', 'Lavanya', 'Leelavathi', 'Likhitha', 'Lohitha', 'Madhavi', 'Madhumitha', 'Madhuri', 'Mahalakshmi',
  'Maheshwari', 'Malathi', 'Malavika', 'Malini', 'Mallika', 'Manasa', 'Mangai', 'Manisha', 'Manjula', 'Manorama',
  'Meenakshi', 'Meera', 'Meghana', 'Menaka', 'Mohana', 'Monisha', 'Mridula', 'Mythili', 'Nagasundari', 'Nalini',
  'Namitha', 'Nandhini', 'Narmada', 'Navya', 'Nayana', 'Neela', 'Neelima', 'Neha', 'Nidhi', 'Niharika',
  'Nikitha', 'Nila', 'Nirmala', 'Nisha', 'Nithya', 'Nivedha', 'Nivedita', 'Padma', 'Padmavathi', 'Pallavi',
  'Parimala', 'Parvathi', 'Pavithra', 'Pooja', 'Poornima', 'Prabha', 'Pragathi', 'Prakashini', 'Pranavi', 'Prarthana',
  'Prathiksha', 'Praveena', 'Preethi', 'Prema', 'Priya', 'Priyadharshini', 'Priyanka', 'Pushpa', 'Rachana', 'Radha',
  'Radhika', 'Ragini', 'Rajeswari', 'Raksha', 'Rakshitha', 'Rama', 'Ramya', 'Ranjani', 'Rashmi', 'Rathika',
  'Ravali', 'Rekha', 'Renuka', 'Reshma', 'Revathi', 'Rithika', 'Rohini', 'Roopa', 'Roshini', 'Rukmani',
  'Sadhana', 'Sahana', 'Sahithi', 'Sajitha', 'Sakshi', 'Saloni', 'Samiksha', 'Samruddhi', 'Sandhya', 'Sangeetha',
  'Sanjana', 'Sankari', 'Santhi', 'Sapna', 'Sarada', 'Saranya', 'Saraswathi', 'Sarika', 'Saroja', 'Sathya',
  'Savitri', 'Seetha', 'Selvi', 'Shalini', 'Shamitha', 'Shanmugi', 'Sharanya', 'Sharmila', 'Sheela', 'Shilpa',
  'Shivani', 'Shobha', 'Shravani', 'Shruti', 'Shwetha', 'Sindhu', 'Sindhuja', 'Sita', 'Sivakami', 'Smriti',
  'Sneha', 'Sowmya', 'Sridevi', 'Srija', 'Srilakshmi', 'Srinidhi', 'Srividya', 'Subbulakshmi', 'Subha', 'Subhadra',
  'Subhashini', 'Sudha', 'Suganya', 'Sujatha', 'Sukanya', 'Sumathi', 'Sumitra', 'Sunitha', 'Supriya', 'Surekha',
  'Sushma', 'Swathi', 'Swetha', 'Tanvi', 'Tara', 'Tejaswini', 'Thamarai', 'Thenmozhi', 'Thirumagal', 'Uma',
  'Usha', 'Vaidehi', 'Vaishali', 'Vaishnavi', 'Vanathi', 'Vandana', 'Vani', 'Vanitha', 'Varalakshmi', 'Varsha',
  'Varshini', 'Vasantha', 'Vasanthi', 'Vasudha', 'Vedavalli', 'Veena', 'Vennila', 'Vidya', 'Vijaya', 'Vijayalakshmi',
  'Vimala', 'Vinodhini', 'Vishalakshi', 'Yamini', 'Yashaswini', 'Yogeshwari', 'Zoya',
];

const LAST_NAMES = [
  'Subramanian', 'Krishnan', 'Ramanathan', 'Venkataraman', 'Natarajan', 'Sundaram', 'Srinivasan', 'Balasubramanian', 'Rajagopal', 'Parthasarathy',
  'Narayanan', 'Viswanathan', 'Chandrasekaran', 'Anantharaman', 'Padmanabhan', 'Seshadri', 'Raghavan', 'Ranganathan', 'Kandasamy', 'Shanmugam',
  'Murugan', 'Palaniappan', 'Arumugam', 'Thirumalai', 'Ganesan', 'Selvaraj', 'Durairaj', 'Senthilnathan', 'Karthikeyan', 'Manikandan',
  'Saravanan', 'Ravichandran', 'Jayakumar', 'Vijayakumar', 'Sivakumar', 'Ashokkumar', 'Prakash', 'Rajendran', 'Mahendran', 'Surendran',
  'Devendran', 'Govindan', 'Ponnusamy', 'Velusamy', 'Thangaraj', 'Nagarajan', 'Palanisamy', 'Ramasamy', 'Kuppusamy', 'Chinnasamy',
  'Reddy', 'Nair', 'Menon', 'Pillai', 'Iyer', 'Iyengar', 'Sharma', 'Verma', 'Gupta', 'Agarwal',
  'Kapoor', 'Malhotra', 'Mehta', 'Patel', 'Desai', 'Joshi', 'Kulkarni', 'Deshmukh', 'Shinde', 'Pawar',
  'Bhat', 'Rao', 'Hegde', 'Kamath', 'Shetty', 'Pai', 'Murthy', 'Sastry', 'Chakraborty', 'Banerjee',
  'Mukherjee', 'Chatterjee', 'Sen', 'Bose', 'Ghosh', 'Dutta', 'Das', 'Roy', 'Mishra', 'Tiwari',
  'Pandey', 'Dubey', 'Shukla', 'Tripathi', 'Srivastava', 'Saxena', 'Khanna', 'Bhatia', 'Sethi', 'Chawla',
  'Arora', 'Sinha', 'Thakur', 'Chauhan', 'Rathore', 'Solanki', 'Choudhary', 'Yadav', 'Kaur', 'Gill',
  'Bedi', 'Saini', 'Bajaj', 'Tandon', 'Nanda', 'Vohra', 'Ahuja', 'Lamba', 'Bhalla', 'Grewal',
  'Kannan', 'Bhaskaran', 'Sankar', 'Elango', 'Muthu', 'Surya', 'Prasad', 'Babu', 'Varma', 'Naidu',
  'Chettiar', 'Mudaliar', 'Gounder', 'Thevar', 'Vellalar', 'Sarma', 'Acharya', 'Nambiar', 'Kurup', 'Warrier',
];

const FACULTY_PREFIX_NAMES = [
  'Abinaya', 'Aishwaryam', 'Amirtha', 'Anandhavalli', 'Angayarkanni', 'Anjugam', 'Arulmozhi', 'Avudaiyammal', 'Banumathi', 'Bhavishya',
  'Bhuvaneshwari', 'Champakam', 'Chellam', 'Chinthamani', 'Dakshayani', 'Dhanakotti', 'Dhanam', 'Dhanalakshmi', 'Elakkiya', 'Ezhil',
  'Gandhimathi', 'Gnana', 'Gowthami', 'Gunavathi', 'Hamsaveni', 'Hemavathi', 'Ilavenil', 'Indrani', 'Iniya', 'Janakavalli',
  'Jayanthi', 'Jeyalakshmi', 'Jothilakshmi', 'Kalaichelvi', 'Kalaimathi', 'Kamatchi', 'Kanchana', 'Kanimozhi', 'Kannagi', 'Karpagam',
  'Karthiyayini', 'Kaviyarasu', 'Kayalvizhi', 'Kokila', 'Kothai', 'Krishnaveni', 'Kumudha', 'Lakshmanan', 'Lathika', 'Loganayaki',
  'Madurai', 'Magalakshmi', 'Mangalam', 'Manimegalai', 'Manonmani', 'Maragatham', 'Mathangi', 'Mayil', 'Meenakumari', 'Mekala',
  'Minalochini', 'Mohanavalli', 'Mookambika', 'Mullai', 'Muthulakshmi', 'Nachiyar', 'Nagai', 'Nallathai', 'Natchathiram', 'Nilavazhagi',
  'Oviya', 'Pachaiyammal', 'Padmaja', 'Panchali', 'Pankajam', 'Parameswari', 'Pattammal', 'Pechiammal', 'Periyathai', 'Poongodi',
  'Poongothai', 'Porkodi', 'Pournami', 'Prabavathi', 'Prasanna', 'Pugal', 'Punyavathi', 'Pushpavalli', 'Rajarajeswari', 'Rajathi',
  'Ramathilagam', 'Rangasamy', 'Rathinam', 'Rukmini', 'Sabitha', 'Sakunthala', 'Sankareswari', 'Saran', 'SarojaDevi', 'Sathiyavani',
  'Selvanayaki', 'Sengamalam', 'Senthamarai', 'Senthilvadivu', 'Sethulakshmi', 'Sevvanthi', 'Shenbagam', 'Sivaranjani', 'Sornam', 'Soundarya',
  'Subhalakshmi', 'Sumangala', 'Sundaravalli', 'Suriyanarayanan', 'Suryakala', 'Swarnalatha', 'Tamilmani', 'Tamilselvi', 'Thangam', 'Thilagam',
  'Thiripurasundari', 'Udayar', 'Umadevi', 'Uthami', 'Vadivambal', 'Vadivu', 'Vairam', 'Valliammai', 'Valarmathi', 'Vasuki',
  'Velvizhi', 'Venkatachalam', 'Vennilavan', 'Vetri', 'Vijayanthi', 'Vijayasree', 'Vilvathai', 'Visalakshi', 'Yadava', 'Yogalakshmi',
  'Abhirami', 'Ahalyaa', 'Alamelumangai', 'Anandhi', 'Annamma', 'Arivazhagi', 'Balambal', 'Bhanupriya', 'Bhargavi', 'Brindavathi',
  'Chandrakala', 'Chellamma', 'Chithirai', 'Deivayani', 'Dhanabagyam', 'Easwari', 'Gajalakshmi', 'Girija', 'Gnanasundari', 'HemaPriya',
];

const FACULTY_LAST_NAMES = [
  'Sundararajan', 'Venkateswaran', 'Krishnamoorthy', 'Subramaniyan', 'Rajasekaran', 'Nataraj', 'Ananthakrishnan', 'Ramachandran', 'Gopalakrishnan', 'Balakrishnan',
  'Muthukumar', 'Sivasubramanian', 'Thiruvenkadam', 'Narayanaswamy', 'Suryanarayanan', 'Kalyanasundaram', 'Somasundaram', 'Jayaraman', 'Parthiban', 'Thiagarajan',
  'Balamurugan', 'Kalidas', 'Venugopal', 'Raghavendra', 'Shankararaman', 'Pattabhiraman', 'Vaidyanathan', 'Chidambaram', 'Visweswaran', 'Kothandaraman',
];

type SubjectType = 'Theory' | 'Practical' | 'Laboratory' | 'Language' | 'Elective' | 'Research';

interface SubjectTemplate {
  name: string;
  type: SubjectType;
  paper: 'Theory' | 'Practical';
  credits: number;
}

const DOMAIN_CURRICULUM: Record<string, SubjectTemplate[]> = {
  computing: [
    { name: 'Programming in C', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Digital Logic & Computer Architecture', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'C Programming Laboratory', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'General English', type: 'Language', paper: 'Theory', credits: 3 },
    { name: 'Tamil / Foundation Language', type: 'Language', paper: 'Theory', credits: 3 },
    { name: 'Discrete Mathematics', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Data Structures & Algorithms', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Object-Oriented Programming with Java', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Java Programming Laboratory', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'Operating Systems', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Database Management Systems', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'DBMS Practical Lab', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'Python Programming', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Web Technologies & UI Design', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Web Development Laboratory', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'Computer Networks', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Software Engineering', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Data Analytics Elective', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Machine Learning Fundamentals', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Cloud Computing Architecture', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Applied AI & Cloud Lab', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'Information Security & Cyber Ethics', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Mobile Application Development', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Mini Project & Viva Voce', type: 'Practical', paper: 'Practical', credits: 4 },
    { name: 'Compiler Design & Formal Languages', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Deep Learning & Neural Networks', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Big Data Frameworks', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Distributed Systems', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'IoT & Embedded Computing Lab', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'Statistical Computing with R', type: 'Practical', paper: 'Practical', credits: 3 },
    { name: 'Natural Language Processing', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Computer Vision Applications', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Data Visualization Lab', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'DevOps & Agile Practice', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Major Capstone Project', type: 'Practical', paper: 'Practical', credits: 5 },
    { name: 'Cognitive Computing Foundations', type: 'Theory', paper: 'Theory', credits: 4 },
  ],
  mathStats: [
    { name: 'Differential Calculus', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Classical Algebra & Trigonometry', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'General English', type: 'Language', paper: 'Theory', credits: 3 },
    { name: 'Tamil / Foundation Language', type: 'Language', paper: 'Theory', credits: 3 },
    { name: 'Descriptive Statistics', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Statistical Computing Practical', type: 'Practical', paper: 'Practical', credits: 2 },
    { name: 'Integral Calculus & Vector Analysis', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Probability Theory & Distributions', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Differential Equations', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Linear Algebra', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Real Analysis I', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'R / Spreadsheet Statistics Lab', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'Complex Analysis', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Abstract Algebra', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Operations Research', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Numerical Methods', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Sampling Theory & Design', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Numerical Analysis Practical', type: 'Practical', paper: 'Practical', credits: 2 },
    { name: 'Graph Theory & Combinatorics', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Stochastic Processes', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Biostatistics Applications', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Statistical Quality Control', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Multivariate Analysis', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Data Modelling Lab', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'Topology & Functional Analysis', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Measure Theory & Integration', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Applied Regression Analysis', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Actuarial Mathematics Elective', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Mathematical Modelling Practical', type: 'Practical', paper: 'Practical', credits: 2 },
    { name: 'Time Series & Forecasting', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Econometrics Elective', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Number Theory & Cryptography', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Optimization Techniques Lab', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'Simulation & Monte Carlo Methods', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Project & Statistical Report', type: 'Practical', paper: 'Practical', credits: 4 },
    { name: 'Fluid Dynamics Fundamentals', type: 'Theory', paper: 'Theory', credits: 4 },
  ],
  physics: [
    { name: 'Properties of Matter & Acoustics', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Mechanics & Relativity', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'General Physics Lab I', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'General English', type: 'Language', paper: 'Theory', credits: 3 },
    { name: 'Tamil / Foundation Language', type: 'Language', paper: 'Theory', credits: 3 },
    { name: 'Thermal Physics & Statistical Mechanics', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Electricity & Magnetism', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Optics & Spectroscopy', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Optics & Electricity Lab', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'Analog & Digital Electronics', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Mathematical Physics', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Electronics Laboratory', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'Atomic & Molecular Physics', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Quantum Mechanics', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Nuclear & Particle Physics', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Solid State Physics', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Electromagnetic Theory', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Modern Physics Lab', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'Astrophysics Elective', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Laser Physics & Fibre Optics', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Microprocessor Applications', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Microprocessor & Interfacing Lab', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'Nanomaterials & Thin Films', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Medical Physics Elective', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Classical Mechanics', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Condensed Matter Physics', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Renewable Energy Physics', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Experimental Physics Project', type: 'Practical', paper: 'Practical', credits: 4 },
    { name: 'Computational Physics', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Computational Physics Lab', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'Semiconductor Devices', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Instrumentation Techniques', type: 'Practical', paper: 'Practical', credits: 3 },
    { name: 'Plasma Physics Elective', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'X-Ray Crystallography', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Photonics Fundamentals', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Spectroscopy Practical', type: 'Laboratory', paper: 'Practical', credits: 2 },
  ],
  chemistry: [
    { name: 'General Chemistry I', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Inorganic Chemistry Foundations', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Volumetric Analysis Lab', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'General English', type: 'Language', paper: 'Theory', credits: 3 },
    { name: 'Tamil / Foundation Language', type: 'Language', paper: 'Theory', credits: 3 },
    { name: 'Organic Reaction Mechanisms', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Physical Chemistry I', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Qualitative Inorganic Analysis Lab', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'Coordination Chemistry', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Stereochemistry & Heterocyclics', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Electrochemistry & Kinetics', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Organic Preparation Lab', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'Thermodynamics & Equilibria', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Analytical & Separation Methods', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Physical Chemistry Lab', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'Quantum Chemistry & Spectroscopy', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Bioinorganic Chemistry', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Natural Products & Biomolecules', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Industrial Chemistry Elective', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Polymer Chemistry', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Gravimetric Analysis Lab', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'Green Chemistry Principles', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Medicinal Chemistry', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Instrumental Analysis Lab', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'Organometallic Chemistry', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Environmental Chemistry', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Surface Chemistry & Catalysis', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Food & Dairy Chemistry', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Photochemistry & Pericyclics', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Chromatography Practical', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'Applied Chemistry Project', type: 'Practical', paper: 'Practical', credits: 4 },
    { name: 'Solid State Chemistry', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Textile & Dye Chemistry', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Agricultural Chemistry', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Synthetic Organic Chemistry', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Spectroscopic Identification Lab', type: 'Laboratory', paper: 'Practical', credits: 2 },
  ],
  plantBio: [
    { name: 'Algae, Fungi & Bryophytes', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Plant Diversity & Anatomy', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Botany Practical Lab I', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'General English', type: 'Language', paper: 'Theory', credits: 3 },
    { name: 'Tamil / Foundation Language', type: 'Language', paper: 'Theory', credits: 3 },
    { name: 'Pteridophytes, Gymnosperms & Paleobotany', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Cell Biology & Genetics', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Microbiology & Plant Pathology', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Microbiology Lab', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'Plant Taxonomy & Economic Botany', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Plant Physiology & Biochemistry', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Plant Physiology Practical', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'Molecular Biology & Bioinformatics', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Plant Tissue Culture & Biotechnology', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Biotechnology Practical Lab', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'Ecology & Biodiversity Conservation', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Phytochemistry Elective', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Horticulture & Floriculture', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Medicinal Botany', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Genetic Engineering', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Molecular Genetics Lab', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'Plant Breeding & Crop Improvement', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Ethnobotany Elective', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Field Study & Herbarium Practical', type: 'Practical', paper: 'Practical', credits: 3 },
    { name: 'Immunology & Bioprocess Technology', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Agricultural Biotechnology', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Algal & Fungal Biotechnology', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Environmental Biotechnology', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Bioethics & Biosafety', type: 'Theory', paper: 'Theory', credits: 3 },
    { name: 'Bioinformatics Practical Lab', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'Plant Embryology & Morphogenesis', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Major Dissertation / Project', type: 'Practical', paper: 'Practical', credits: 4 },
    { name: 'Mushroom Cultivation Practical', type: 'Practical', paper: 'Practical', credits: 2 },
    { name: 'Organic Farming Elective', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Phytohormones & Stress Biology', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Analytical Botany Lab', type: 'Laboratory', paper: 'Practical', credits: 2 },
  ],
  commerce: [
    { name: 'Financial Accounting I', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Business Organization & Management', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'General English', type: 'Language', paper: 'Theory', credits: 3 },
    { name: 'Tamil / Foundation Language', type: 'Language', paper: 'Theory', credits: 3 },
    { name: 'Business Economics', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Tally & Accounting Practice Lab', type: 'Practical', paper: 'Practical', credits: 2 },
    { name: 'Corporate Accounting', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Business Law & Regulatory Framework', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Cost Accounting', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Banking Theory & Practice', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Marketing Management', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Spreadsheet Modelling for Finance', type: 'Practical', paper: 'Practical', credits: 2 },
    { name: 'Management Accounting', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Income Tax Law & Practice', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Auditing & Assurance', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Company Law & Secretarial Practice', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'E-Commerce & Digital Payments', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Business Communication Practical', type: 'Practical', paper: 'Practical', credits: 2 },
    { name: 'Financial Management', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Goods & Services Tax (GST)', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Investment & Portfolio Management', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Human Resource Management', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Entrepreneurship Development', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Computerised Tax Filing Lab', type: 'Practical', paper: 'Practical', credits: 2 },
    { name: 'International Trade & Finance', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Financial Markets & Institutions', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Insurance & Risk Management', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Business Analytics Elective', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Corporate Governance & Ethics', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Capstone Business Project', type: 'Practical', paper: 'Practical', credits: 4 },
    { name: 'Strategic Management', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Supply Chain & Logistics', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Retail Management', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Financial Reporting Standards', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Office Automation Lab', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'Quantitative Techniques for Business', type: 'Theory', paper: 'Theory', credits: 4 },
  ],
  economics: [
    { name: 'Microeconomics I', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Macroeconomics I', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'General English', type: 'Language', paper: 'Theory', credits: 3 },
    { name: 'Tamil / Foundation Language', type: 'Language', paper: 'Theory', credits: 3 },
    { name: 'Statistical Methods for Economics', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Economic Data Analysis Practical', type: 'Practical', paper: 'Practical', credits: 2 },
    { name: 'Microeconomics II', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Macroeconomics II', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Indian Economic Development', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Mathematical Economics', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Monetary Economics', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Public Finance', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'International Economics', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Econometrics Foundations', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Econometric Software Lab', type: 'Practical', paper: 'Practical', credits: 2 },
    { name: 'Environmental Economics', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Agricultural & Rural Economics', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Industrial Economics', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Labour Economics', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Development Economics', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Fiscal Policy & Budgeting', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Health Economics Elective', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Tamil Nadu Economy', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Policy Evaluation Project', type: 'Practical', paper: 'Practical', credits: 4 },
    { name: 'Gender & Development Studies', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'History of Economic Thought', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Capital Market Operations', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Behavioral Economics', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Survey Methods Practical', type: 'Practical', paper: 'Practical', credits: 2 },
    { name: 'Financial Econometrics', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Urban & Regional Economics', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Trade Policy & WTO', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Data Visualization for Policy', type: 'Practical', paper: 'Practical', credits: 2 },
    { name: 'Economic Forecasting', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Energy Economics', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Research Seminar', type: 'Practical', paper: 'Practical', credits: 2 },
  ],
  historyTourism: [
    { name: 'History of Ancient India', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Principles of Tourism & Hospitality', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'General English', type: 'Language', paper: 'Theory', credits: 3 },
    { name: 'Tamil / Foundation Language', type: 'Language', paper: 'Theory', credits: 3 },
    { name: 'History of Tamil Nadu', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Heritage & Map Study Practical', type: 'Practical', paper: 'Practical', credits: 2 },
    { name: 'Medieval Indian History', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Modern Indian History', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Cultural Heritage of India', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Travel Agency & Tour Operations', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Indian Constitution & Governance', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Itinerary Planning Practical', type: 'Practical', paper: 'Practical', credits: 2 },
    { name: 'World Civilizations', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Archaeology & Epigraphy Basics', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Hospitality & Front Office Ops', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Eco-Tourism & Sustainable Travel', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Museology & Archives', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Field Heritage Documentation', type: 'Practical', paper: 'Practical', credits: 3 },
    { name: 'Aviation & Ticketing Systems', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Modern Europe & International Relations', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Medical & Wellness Tourism', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Historiography & Research Methods', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Human Rights in India', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Destination Marketing Practical', type: 'Practical', paper: 'Practical', credits: 2 },
    { name: 'Temple Architecture of South India', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Event & MICE Management', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Tourism Law & Ethics', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Contemporary Indian History', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Cultural Journalism Elective', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Tourism Internship & Report', type: 'Practical', paper: 'Practical', credits: 4 },
    { name: 'Global Geography for Tourism', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Digital Tourism Platforms', type: 'Practical', paper: 'Practical', credits: 2 },
    { name: 'Freedom Movement Studies', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Culinary Tourism Elective', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Asian History Overview', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Guided Tour Simulation Lab', type: 'Practical', paper: 'Practical', credits: 2 },
  ],
  english: [
    { name: 'British Literature I (Chaucer to Milton)', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Indian Writing in English', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'General English / Prose', type: 'Language', paper: 'Theory', credits: 3 },
    { name: 'Tamil / Foundation Language', type: 'Language', paper: 'Theory', credits: 3 },
    { name: 'Phonetics & Spoken English', type: 'Theory', paper: 'Theory', credits: 3 },
    { name: 'Language & Communication Lab', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'British Literature II (Restoration & Romantic)', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'American Literature', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Shakespeare Studies', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Literary Criticism & Theory', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Modern English Grammar', type: 'Language', paper: 'Theory', credits: 3 },
    { name: 'Creative Writing Workshop', type: 'Practical', paper: 'Practical', credits: 2 },
    { name: 'Victorian & Modern Literature', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Postcolonial Literatures', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'World Literature in Translation', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Women’s Writing & Gender Studies', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Drama & Performance Studies', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Theatre & Presentation Practical', type: 'Practical', paper: 'Practical', credits: 2 },
    { name: 'Applied Linguistics', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'English Language Teaching (ELT)', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Media Writing & Editing', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Contemporary Fiction', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Ecocriticism Elective', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Translation Practice Workshop', type: 'Practical', paper: 'Practical', credits: 2 },
    { name: 'Literary Research Methods', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Cultural Studies', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Commonwealth Literature', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Diaspora Writing', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Content Writing & Copy Editing', type: 'Practical', paper: 'Practical', credits: 3 },
    { name: 'Dissertation & Viva Voce', type: 'Practical', paper: 'Practical', credits: 4 },
    { name: 'Comparative Literature', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Film & Literature Adaptation', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Rhetoric & Composition', type: 'Language', paper: 'Theory', credits: 3 },
    { name: 'Technical Writing', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Subaltern Studies', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Digital Humanities Practical', type: 'Practical', paper: 'Practical', credits: 2 },
  ],
  tamil: [
    { name: 'Sangam Literature (Ikkala Ilakkiyam)', type: 'Language', paper: 'Theory', credits: 4 },
    { name: 'Classical Tamil Grammar (Tolkappiyam)', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Bhakti & Epic Literature', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'General English', type: 'Language', paper: 'Theory', credits: 3 },
    { name: 'Tamil Literary History', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Tamil Computing & Typography Lab', type: 'Practical', paper: 'Practical', credits: 2 },
    { name: 'Modern Tamil Poetry & Prose', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Folklore & Cultural Traditions', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Comparative Dravidian Studies', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Tamil Journalism & Media Writing', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Translation Theory & Practice', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Manuscriptology Workshop', type: 'Practical', paper: 'Practical', credits: 2 },
    { name: 'Siddha & Ethical Literature', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Tamil Aesthetics & Poetics', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Feminist Literature in Tamil', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Research Project & Dissertation', type: 'Practical', paper: 'Practical', credits: 4 },
    { name: 'Temple Arts & Epigraphy', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Tamil Drama & Stage Craft', type: 'Practical', paper: 'Practical', credits: 2 },
  ],
  media: [
    { name: 'Introduction to Communication', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Visual Design & Composition', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Graphic Design Lab', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'General English', type: 'Language', paper: 'Theory', credits: 3 },
    { name: 'Tamil / Foundation Language', type: 'Language', paper: 'Theory', credits: 3 },
    { name: 'Photography Basics Practical', type: 'Practical', paper: 'Practical', credits: 3 },
    { name: 'Reporting & News Writing', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Advertising & Brand Communication', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Audio Production & Radio Lab', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'Film Studies & Criticism', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Media Laws & Ethics', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Video Editing Studio Lab', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'Television Production', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Digital Media & Social Strategy', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: '3D Animation Fundamentals', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Animation & Motion Graphics Lab', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'Public Relations & Corporate Comm.', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Documentary Filmmaking Practical', type: 'Practical', paper: 'Practical', credits: 3 },
    { name: 'Scriptwriting & Storyboarding', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Media Research Methods', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Web Design & UI Prototyping Lab', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'Broadcast Journalism', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Photojournalism Elective', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Final Portfolio & Short Film', type: 'Practical', paper: 'Practical', credits: 5 },
    { name: 'Development Communication', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Data Journalism Lab', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'Event & Stage Media Production', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Sound Engineering Fundamentals', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Visual Effects Lab', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'Media Entrepreneurship', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Print Layout & Typography', type: 'Practical', paper: 'Practical', credits: 2 },
    { name: 'New Media Analytics', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Cinematography Workshop', type: 'Practical', paper: 'Practical', credits: 3 },
    { name: 'Cross-Cultural Communication', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Media Psychology', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Studio Internship', type: 'Practical', paper: 'Practical', credits: 4 },
  ],
  nutrition: [
    { name: 'Human Physiology', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Principles of Food Science', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Food Chemistry & Prep Lab', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'General English', type: 'Language', paper: 'Theory', credits: 3 },
    { name: 'Tamil / Foundation Language', type: 'Language', paper: 'Theory', credits: 3 },
    { name: 'Human Nutrition Across Lifespan', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Nutritional Biochemistry', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Food Microbiology & Safety', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Biochemistry Analysis Lab', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'Clinical Nutrition & Diet Therapy', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Institutional Food Service Mgmt.', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Dietetics & Menu Planning Lab', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'Community & Public Health Nutrition', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Food Preservation & Packaging', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Therapeutic Nutrition II', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Quantity Cookery Practical', type: 'Practical', paper: 'Practical', credits: 3 },
    { name: 'Sports & Fitness Nutrition', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Food Quality Control Lab', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'Paediatric & Geriatric Nutrition', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Bakery & Confectionery Elective', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Hospital Dietetics Internship', type: 'Practical', paper: 'Practical', credits: 4 },
    { name: 'Food Hygiene & Sanitation', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Nutraceuticals & Functional Foods', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Sensory Evaluation Practical', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'Research Methods in Nutrition', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Epidemiology & Biostatistics', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Food Product Development Lab', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'Nutrition Counselling Skills', type: 'Practical', paper: 'Practical', credits: 3 },
    { name: 'Food Laws & Standards (FSSAI)', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Dissertation & Viva Voce', type: 'Practical', paper: 'Practical', credits: 4 },
    { name: 'Metabolic Disorders & Care', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Maternal Health Nutrition', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Catering Accounting', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Food Biotechnology', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Culinary Arts Practical', type: 'Practical', paper: 'Practical', credits: 2 },
    { name: 'Clinical Case Study Lab', type: 'Practical', paper: 'Practical', credits: 2 },
  ],
  psychology: [
    { name: 'General Psychology I', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Biological Bases of Behaviour', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Experimental Psychology Lab I', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'General English', type: 'Language', paper: 'Theory', credits: 3 },
    { name: 'Tamil / Foundation Language', type: 'Language', paper: 'Theory', credits: 3 },
    { name: 'Developmental Psychology', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Social Psychology', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Cognitive Psychology', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Psychological Testing Lab', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'Abnormal & Clinical Psychology', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Counselling Theories & Practice', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Counselling Skills Practicum', type: 'Practical', paper: 'Practical', credits: 3 },
    { name: 'Statistics in Behavioural Science', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Organizational Behaviour', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Positive Psychology', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Psychometry & Assessment Lab', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'Health Psychology', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Educational Psychology', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Psychotherapy Interventions', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Child & Adolescent Guidance', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Clinical Case Practicum', type: 'Practical', paper: 'Practical', credits: 4 },
    { name: 'Research Design in Psychology', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Sports Psychology Elective', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Supervised Field Internship', type: 'Practical', paper: 'Practical', credits: 4 },
    { name: 'Family & Marital Counselling', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Personality Theories', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Forensic Psychology Elective', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Neuropsychology Basics', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'SPSS Data Analysis Lab', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'Dissertation & Viva Voce', type: 'Practical', paper: 'Practical', credits: 4 },
    { name: 'Cross-Cultural Psychology', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Community Mental Health', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Diagnostic Assessment Lab', type: 'Laboratory', paper: 'Practical', credits: 2 },
    { name: 'Stress & Coping Workshop', type: 'Practical', paper: 'Practical', credits: 2 },
    { name: 'Environmental Psychology', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Ethics in Counselling Practice', type: 'Theory', paper: 'Theory', credits: 3 },
  ],
  socialWorkHrm: [
    { name: 'Foundations of Social Work', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Human Resource Management Systems', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Sociology for Social Work', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Field Work Practicum I', type: 'Practical', paper: 'Practical', credits: 4 },
    { name: 'Organizational Behaviour', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Social Case Work', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Social Group Work', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Labour Welfare & Industrial Relations', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Community Organization Practice', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Field Work Practicum II', type: 'Practical', paper: 'Practical', credits: 4 },
    { name: 'Research Methodology & Statistics', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Training & Talent Development', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Compensation & Performance Mgmt.', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'NGO Management & CSR', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'HR Analytics Practical', type: 'Practical', paper: 'Practical', credits: 2 },
    { name: 'Social Policy & Legislation', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Employee Law & Compliance', type: 'Theory', paper: 'Theory', credits: 4 },
    { name: 'Mental Health & Psychiatric Social Work', type: 'Elective', paper: 'Theory', credits: 3 },
    { name: 'Block Placement & Dissertation', type: 'Practical', paper: 'Practical', credits: 5 },
    { name: 'Strategic HR & Change Mgmt.', type: 'Theory', paper: 'Theory', credits: 4 },
  ],
};

function getDomainKey(programme: string): keyof typeof DOMAIN_CURRICULUM {
  const p = programme.toLowerCase();
  if (p.includes('b.c.a') || p.includes('computer science') || p.includes('artificial intelligence') || p.includes('data science') || p.includes('cognitive')) return 'computing';
  if (p.includes('mathematics') || p.includes('statistics') || p.includes('bio-statistics')) return 'mathStats';
  if (p.includes('physics')) return 'physics';
  if (p.includes('chemistry')) return 'chemistry';
  if (p.includes('plant biology') || p.includes('biotech')) return 'plantBio';
  if (p.includes('nutrition') || p.includes('dietetics') || p.includes('home science')) return 'nutrition';
  if (p.includes('psychology') || p.includes('counselling')) return 'psychology';
  if (p.includes('visual communication') || p.includes('journalism')) return 'media';
  if (p.includes('social work') || p.includes('human resource')) return 'socialWorkHrm';
  if (p.includes('economics')) return 'economics';
  if (p.includes('history') || p.includes('tourism')) return 'historyTourism';
  if (p.includes('tamil')) return 'tamil';
  if (p.includes('english')) return 'english';
  return 'commerce';
}

function getCategoryPrefix(cat: AcademicCategory): string {
  switch (cat) {
    case 'UG Aided': return 'UA';
    case 'UG Self-Finance': return 'US';
    case 'PG Self-Finance': return 'PG';
    case 'M.Phil.': return 'MP';
    case 'Ph.D.': return 'PH';
  }
}

function getSectionsForSeedProgramme(cat: AcademicCategory, prog: string): string[] {
  if (cat === 'UG Self-Finance' && normalizeProgrammeKey(prog) === 'B.C.A') {
    return [...DEFAULT_BCA_SECTIONS];
  }
  return ['A'];
}

function buildSemesterSubjects(
  cat: AcademicCategory,
  prog: string,
  semIndex: number,
  semester: string,
  prefix: string,
  pIdx: number
): Array<{
  subjectName: string;
  subjectCode: string | null;
  subjectType: SubjectType;
  paperClassification: 'Theory' | 'Practical';
  credits: number;
  isDemoCurriculum: number;
  curriculumSource: 'Configured' | 'Demonstration';
}> {
  const domain = getDomainKey(prog);
  const pool = DOMAIN_CURRICULUM[domain];
  const isResearch = cat === 'M.Phil.' || cat === 'Ph.D.';
  const count = cat === 'UG Aided' || cat === 'UG Self-Finance' ? 6 : cat === 'PG Self-Finance' ? 5 : cat === 'M.Phil.' ? 4 : 3;

  const list: Array<{
    subjectName: string;
    subjectCode: string | null;
    subjectType: SubjectType;
    paperClassification: 'Theory' | 'Practical';
    credits: number;
    isDemoCurriculum: number;
    curriculumSource: 'Configured' | 'Demonstration';
  }> = [];

  if (isResearch) {
    const shortProg = prog.replace(/\(.*?\)/g, '').trim().slice(0, 28);
    if (cat === 'M.Phil.') {
      const mPhilTemplates: SubjectTemplate[] = semIndex === 0
        ? [
            { name: `Research Methodology (${shortProg})`, type: 'Research', paper: 'Theory', credits: 4 },
            { name: `Advanced Core Paper — ${shortProg}`, type: 'Theory', paper: 'Theory', credits: 4 },
            { name: `Elective Specialisation — ${shortProg}`, type: 'Elective', paper: 'Theory', credits: 4 },
            { name: `Literature Review & Seminar`, type: 'Practical', paper: 'Practical', credits: 2 },
          ]
        : [
            { name: `Applied Research Seminar (${shortProg})`, type: 'Research', paper: 'Theory', credits: 3 },
            { name: `Data Analysis & Fieldwork Lab`, type: 'Practical', paper: 'Practical', credits: 4 },
            { name: `Teaching & Academic Writing Elective`, type: 'Elective', paper: 'Theory', credits: 3 },
            { name: `M.Phil. Dissertation & Viva Voce`, type: 'Research', paper: 'Practical', credits: 8 },
          ];
      mPhilTemplates.slice(0, count).forEach((t, idx) => {
        list.push({
          subjectName: t.name,
          subjectCode: `DEMO-${prefix}${String(pIdx).padStart(2, '0')}-S${semester}-${String(idx + 1).padStart(2, '0')}`,
          subjectType: t.type,
          paperClassification: t.paper,
          credits: t.credits,
          isDemoCurriculum: 1,
          curriculumSource: 'Demonstration',
        });
      });
      return list;
    }

    // Ph.D. coursework & research structure
    const phdTemplates: SubjectTemplate[] = semIndex === 0
      ? [
          { name: `Doctoral Research Methodology (${shortProg})`, type: 'Research', paper: 'Theory', credits: 4 },
          { name: `Research & Publication Ethics`, type: 'Theory', paper: 'Theory', credits: 2 },
          { name: `Domain Literature Seminar (${shortProg})`, type: 'Research', paper: 'Practical', credits: 4 },
        ]
      : [
          { name: `Specialised Area Paper (${shortProg})`, type: 'Elective', paper: 'Theory', credits: 4 },
          { name: `Doctoral Progress Colloquium`, type: 'Research', paper: 'Practical', credits: 4 },
          { name: `Ph.D. Thesis Drafting & Review`, type: 'Research', paper: 'Practical', credits: 6 },
        ];
    phdTemplates.slice(0, count).forEach((t, idx) => {
      list.push({
        subjectName: t.name,
        subjectCode: `DEMO-${prefix}${String(pIdx).padStart(2, '0')}-S${semester}-${String(idx + 1).padStart(2, '0')}`,
        subjectType: t.type,
        paperClassification: t.paper,
        credits: t.credits,
        isDemoCurriculum: 1,
        curriculumSource: 'Demonstration',
      });
    });
    return list;
  }

  // For B.C.A (UG Self-Finance), preserve the 11 confirmed configured subjects as 'Configured' (is_demo_curriculum = 0)
  const usedNames = new Set<string>();
  if (cat === 'UG Self-Finance' && normalizeProgrammeKey(prog) === 'B.C.A') {
    const bcaConfiguredBySem: Record<string, Array<{ name: string; type: SubjectType; paper: 'Theory' | 'Practical'; credits: number }>> = {
      I: [{ name: 'Data Structures', type: 'Theory', paper: 'Theory', credits: 4 }],
      II: [{ name: 'Java', type: 'Theory', paper: 'Theory', credits: 4 }],
      III: [
        { name: 'Database Management Systems', type: 'Theory', paper: 'Theory', credits: 4 },
        { name: 'DBMS Lab', type: 'Laboratory', paper: 'Practical', credits: 2 },
        { name: 'RDBMS', type: 'Theory', paper: 'Theory', credits: 4 },
        { name: 'Web Technology Lab', type: 'Laboratory', paper: 'Practical', credits: 2 },
      ],
      IV: [
        { name: 'Python', type: 'Theory', paper: 'Theory', credits: 4 },
        { name: 'Software Engineering', type: 'Theory', paper: 'Theory', credits: 4 },
      ],
      V: [
        { name: 'Cloud Computing', type: 'Theory', paper: 'Theory', credits: 4 },
        { name: 'Cybersecurity', type: 'Elective', paper: 'Theory', credits: 3 },
      ],
      VI: [{ name: 'Machine Learning', type: 'Theory', paper: 'Theory', credits: 4 }],
    };
    const configured = bcaConfiguredBySem[semester] ?? [];
    for (const c of configured) {
      usedNames.add(c.name.toLowerCase());
      list.push({
        subjectName: c.name,
        subjectCode: null, // Never fabricate official codes for confirmed subjects
        subjectType: c.type,
        paperClassification: c.paper,
        credits: c.credits,
        isDemoCurriculum: 0,
        curriculumSource: 'Configured',
      });
    }
  }

  let cursor = (semIndex * count) % pool.length;
  let safety = 0;
  let hasPractical = list.some((s) => s.paperClassification === 'Practical');

  while (list.length < count && safety < pool.length * 2) {
    const candidate = pool[cursor % pool.length];
    cursor += 1;
    safety += 1;
    if (usedNames.has(candidate.name.toLowerCase())) continue;

    // Ensure every semester has at least 1 Practical/Laboratory subject
    if (list.length === count - 1 && !hasPractical && candidate.paper !== 'Practical') {
      continue;
    }

    usedNames.add(candidate.name.toLowerCase());
    if (candidate.paper === 'Practical') hasPractical = true;
    list.push({
      subjectName: candidate.name,
      subjectCode: `DEMO-${prefix}${String(pIdx).padStart(2, '0')}-S${semester}-${String(list.length + 1).padStart(2, '0')}`,
      subjectType: candidate.type,
      paperClassification: candidate.paper,
      credits: candidate.credits,
      isDemoCurriculum: 1,
      curriculumSource: 'Demonstration',
    });
  }

  // Fallback practical if pool didn't hit one cleanly
  if (list.length < count) {
    const fallbackName = `Applied ${prog.replace(/\(.*?\)/g, '').trim().slice(0, 22)} Practical Sem ${semester}`;
    list.push({
      subjectName: fallbackName,
      subjectCode: `DEMO-${prefix}${String(pIdx).padStart(2, '0')}-S${semester}-${String(list.length + 1).padStart(2, '0')}`,
      subjectType: 'Practical',
      paperClassification: 'Practical',
      credits: 2,
      isDemoCurriculum: 1,
      curriculumSource: 'Demonstration',
    });
  }

  return list;
}

function intervalsOverlap(a: [number, number], b: [number, number]): boolean {
  return a[0] < b[1] && a[1] > b[0];
}

function isFree(booked: Map<string, Array<[number, number]>>, key: string, slot: [number, number]): boolean {
  const arr = booked.get(key);
  if (!arr) return true;
  return arr.every((existing) => !intervalsOverlap(existing, slot));
}

function markBooked(booked: Map<string, Array<[number, number]>>, key: string, slot: [number, number]): void {
  const arr = booked.get(key);
  if (arr) arr.push(slot);
  else booked.set(key, [slot]);
}

const ODD_DAY_DATES: Record<string, string> = {
  'Day 1': '2026-08-03',
  'Day 2': '2026-08-04',
  'Day 3': '2026-08-05',
  'Day 4': '2026-08-06',
  'Day 5': '2026-08-07',
};

const EVEN_DAY_DATES: Record<string, string> = {
  'Day 1': '2027-01-04',
  'Day 2': '2027-01-05',
  'Day 3': '2027-01-06',
  'Day 4': '2027-01-07',
  'Day 5': '2027-01-08',
};

export interface ExpansionSummary {
  skipped: boolean;
  studentsInserted: number;
  subjectsInserted: number;
  facultyInserted: number;
  timetableInserted: number;
  programmesCovered: number;
}

export function syncAcademicExpansionMigration(): ExpansionSummary {
  const flag = db.prepare(`SELECT value FROM app_settings WHERE key = 'migration_v8_multidept_expansion_done'`).get() as
    | { value: string }
    | undefined;
  if (flag?.value === '1') {
    return {
      skipped: true,
      studentsInserted: 0,
      subjectsInserted: 0,
      facultyInserted: 0,
      timetableInserted: 0,
      programmesCovered: 63,
    };
  }

  const now = new Date().toISOString();

  // Collect all existing names to guarantee zero duplicates
  const usedStudentNames = new Set<string>();
  const existingRosterNames = db.prepare(`SELECT full_name FROM approved_student_roster`).all() as Array<{ full_name: string }>;
  for (const r of existingRosterNames) usedStudentNames.add(r.full_name.trim().toLowerCase());
  const existingUserNames = db.prepare(`SELECT full_name FROM users`).all() as Array<{ full_name: string }>;
  for (const u of existingUserNames) usedStudentNames.add(u.full_name.trim().toLowerCase());

  const existingRollNumbers = new Set<string>(
    (db.prepare(`SELECT roll_number FROM approved_student_roster WHERE roll_number IS NOT NULL`).all() as Array<{ roll_number: string }>)
      .map((r) => r.roll_number.trim().toUpperCase())
  );

  // Deterministic unique name generator (no repeats anywhere)
  let nameCursor = 0;
  function nextUniqueStudentName(): string {
    while (nameCursor < FIRST_NAMES.length * LAST_NAMES.length * 2) {
      const i = nameCursor % FIRST_NAMES.length;
      const j = Math.floor(nameCursor / FIRST_NAMES.length) % LAST_NAMES.length;
      const cycle = Math.floor(nameCursor / (FIRST_NAMES.length * LAST_NAMES.length));
      nameCursor += 1;
      const candidate =
        cycle === 0
          ? `${FIRST_NAMES[i]} ${LAST_NAMES[j]}`
          : `${FIRST_NAMES[i]} ${LAST_NAMES[(j + 7) % LAST_NAMES.length]} ${String.fromCharCode(65 + (cycle % 26))}`;
      const key = candidate.toLowerCase();
      if (!usedStudentNames.has(key)) {
        usedStudentNames.add(key);
        return candidate;
      }
    }
    return `Demo Student ${nameCursor++}`;
  }

  let facCursor = 0;
  function nextUniqueFacultyName(): string {
    while (facCursor < FACULTY_PREFIX_NAMES.length * FACULTY_LAST_NAMES.length) {
      const i = facCursor % FACULTY_PREFIX_NAMES.length;
      const j = Math.floor(facCursor / FACULTY_PREFIX_NAMES.length) % FACULTY_LAST_NAMES.length;
      facCursor += 1;
      const candidate = `${FACULTY_PREFIX_NAMES[i]} ${FACULTY_LAST_NAMES[j]}`;
      const key = candidate.toLowerCase();
      if (!usedStudentNames.has(key)) {
        usedStudentNames.add(key);
        return candidate;
      }
    }
    return `Demo Faculty ${facCursor++}`;
  }

  // Load real configured campus rooms & labs (preserve real resources)
  const classrooms = (db.prepare(`
    SELECT room_name, block, capacity FROM campus_rooms
    WHERE is_active = 1 AND room_type = 'Classroom'
    ORDER BY block, room_name
  `).all() as Array<{ room_name: string; block: string; capacity: number | null }>);

  const labs = (db.prepare(`
    SELECT room_name, block, capacity FROM campus_rooms
    WHERE is_active = 1 AND room_type = 'Laboratory'
    ORDER BY block, room_name
  `).all() as Array<{ room_name: string; block: string; capacity: number | null }>);

  // Backfill additive metadata on existing TT-001..TT-005 without modifying their times, venues, or titles
  db.prepare(`
    UPDATE timetable_records
    SET academic_category = COALESCE(academic_category, 'UG Self-Finance'),
        programme = COALESCE(programme, 'B.C.A'),
        semester = COALESCE(semester, CASE academic_year WHEN 'First Year' THEN 'I' WHEN 'Second Year' THEN 'III' WHEN 'Third Year' THEN 'V' ELSE 'III' END),
        shift = COALESCE(shift, 'Shift 2 (Afternoon)'),
        is_demo = 1,
        curriculum_source = COALESCE(curriculum_source, 'Configured')
    WHERE academic_category IS NULL OR programme IS NULL OR semester IS NULL OR shift IS NULL
  `).run();

  // Compute one shared demo password hash (fast!) for new fictional demo faculty accounts
  const sharedFacultyPwdHash = hashPassword('Demo@2026');

  const insRoster = db.prepare(`
    INSERT OR IGNORE INTO approved_student_roster (
      id, full_name, linked_user_id, roll_number, department, programme, academic_category,
      academic_year, semester, class_section, academic_status, is_hostel_resident,
      leaderboard_eligible, is_fictional_sample, is_demo, is_demo_expansion, record_origin, updated_at
    ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, 'Active', ?, 0, 0, 1, 1, 'demo_expansion', ?)
  `);

  const insSubject = db.prepare(`
    INSERT OR IGNORE INTO programme_subjects (
      id, academic_category, programme, academic_year, semester, subject_name, subject_code,
      subject_type, paper_classification, credits, is_demo_curriculum, curriculum_source, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const upsertConfig = db.prepare(`
    INSERT INTO programme_academic_configs (config_key, academic_category, programme, sections, subjects, updated_by, updated_at)
    VALUES (?, ?, ?, ?, ?, 'SYSTEM', ?)
    ON CONFLICT(config_key) DO UPDATE SET
      sections = excluded.sections,
      subjects = excluded.subjects,
      updated_at = excluded.updated_at
  `);

  const insFaculty = db.prepare(`
    INSERT OR IGNORE INTO users (
      id, login_id, password_hash, full_name, base_role, staff_classification,
      job_title, official_designation, institutional_id, department, programme, academic_category,
      academic_year, class_section, is_hostel_resident, is_fictional_legacy, is_demo, is_active,
      assigned_classes, assigned_subjects, permissions, created_at
    ) VALUES (?, ?, ?, ?, 'Faculty/Staff', 'Faculty Member', ?, ?, ?, ?, ?, ?, NULL, NULL, 0, 0, 1, 1, ?, ?, '[]', ?)
  `);

  const insTimetable = db.prepare(`
    INSERT OR IGNORE INTO timetable_records (
      id, department, academic_category, programme, academic_year, semester, class_section,
      shift, activity_type, title, description, category, subject_id,
      faculty_id, faculty_name, substitution_faculty_id, substitution_faculty_name, substitution_note,
      event_date, day_order, start_time, end_time, venue, lab_details,
      is_demo, curriculum_source, created_by, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Class', ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?, ?, ?, ?, ?, ?, 1, ?, 'DEMO-SA-001', ?)
  `);

  // Track occupied intervals to guarantee ZERO clashes across the entire DB!
  const venueBooked = new Map<string, Array<[number, number]>>();
  const facultyBooked = new Map<string, Array<[number, number]>>();
  const sectionBooked = new Map<string, Array<[number, number]>>();

  // Pre-seed bookings from any existing timetable records so new entries never collide with TT-001..TT-005
  const existingTt = db.prepare(`SELECT event_date, day_order, start_time, end_time, venue, faculty_id, department, class_section FROM timetable_records`).all() as Array<Record<string, unknown>>;
  for (const r of existingTt) {
    const s = parseTimeToMinutes(String(r.start_time));
    const e = parseTimeToMinutes(String(r.end_time));
    if (s === null || e === null) continue;
    const dDate = String(r.event_date);
    const dOrder = String(r.day_order);
    markBooked(venueBooked, `${dDate}|${String(r.venue).toLowerCase()}`, [s, e]);
    markBooked(venueBooked, `${dOrder}|${String(r.venue).toLowerCase()}`, [s, e]);
    if (r.faculty_id) {
      markBooked(facultyBooked, `${dDate}|${String(r.faculty_id)}`, [s, e]);
      markBooked(facultyBooked, `${dOrder}|${String(r.faculty_id)}`, [s, e]);
    }
    markBooked(sectionBooked, `${dDate}|${String(r.department)}|${String(r.class_section)}`, [s, e]);
  }

  let studentsInserted = 0;
  let subjectsInserted = 0;
  let facultyInserted = 0;
  let timetableInserted = 0;
  let globalFacIdx = 0;
  let classCursor = 0;
  let labCursor = 0;
  let sectionGlobalIdx = 0;

  db.exec('BEGIN');
  try {
    for (const cat of ACADEMIC_CATEGORIES) {
      const prefix = getCategoryPrefix(cat);
      const structure = getProgrammeStructure(cat);
      const shift = getShiftForCategory(cat);
      const progs = PROGRAMMES_BY_CATEGORY[cat];

      progs.forEach((prog, progZeroIdx) => {
        const pIdx = progZeroIdx + 1;
        const normProg = normalizeProgrammeKey(prog);
        const sections = getSectionsForSeedProgramme(cat, prog);
        const allProgSubjectNames = new Set<string>();

        // Preserve any already-configured BCA subjects in programme_academic_configs
        if (cat === 'UG Self-Finance' && normProg === 'B.C.A') {
          for (const subj of DEFAULT_BCA_SUBJECTS) allProgSubjectNames.add(subj);
        }

        // 1. Seed semester-wise subjects for every applicable year & semester
        const subjectsBySemester = new Map<string, Array<{
          id: string;
          subjectName: string;
          subjectCode: string | null;
          subjectType: SubjectType;
          paperClassification: 'Theory' | 'Practical';
          credits: number;
          isDemoCurriculum: number;
          curriculumSource: 'Configured' | 'Demonstration';
        }>>();

        let semGlobalIdx = 0;
        for (const year of structure.years) {
          const sems = structure.semestersByYear[year] ?? [];
          for (const sem of sems) {
            const semSubjects = buildSemesterSubjects(cat, prog, semGlobalIdx, sem, prefix, pIdx);
            semGlobalIdx += 1;

            const savedList: Array<{
              id: string;
              subjectName: string;
              subjectCode: string | null;
              subjectType: SubjectType;
              paperClassification: 'Theory' | 'Practical';
              credits: number;
              isDemoCurriculum: number;
              curriculumSource: 'Configured' | 'Demonstration';
            }> = [];

            semSubjects.forEach((s, sIdx) => {
              const id = `SUBJ-${prefix}${String(pIdx).padStart(2, '0')}-S${sem}-${String(sIdx + 1).padStart(2, '0')}`;
              const info = insSubject.run(
                id,
                cat,
                normProg,
                year,
                sem,
                s.subjectName,
                s.subjectCode,
                s.subjectType,
                s.paperClassification,
                s.credits,
                s.isDemoCurriculum,
                s.curriculumSource,
                now,
                now
              );
              if (Number(info.changes) > 0) subjectsInserted += 1;
              allProgSubjectNames.add(s.subjectName);
              savedList.push({ id, ...s });
            });

            subjectsBySemester.set(sem, savedList);
          }
        }

        // Sync programme_academic_configs so existing modules see all 63 programmes, sections & subjects
        const configKey = makeProgrammeConfigKey(cat, normProg);
        upsertConfig.run(
          configKey,
          cat,
          normProg,
          JSON.stringify(sections),
          JSON.stringify(Array.from(allProgSubjectNames)),
          now
        );

        // 2. Seed ≥50 unique fictional demo students per (programme, year, semester, section)
        //    AND create 1 dedicated demo faculty per (programme, year, section) so timetable has zero faculty clashes
        for (let yIdx = 0; yIdx < structure.years.length; yIdx++) {
          const year = structure.years[yIdx];
          const yearNum = yIdx + 1;
          const sems = structure.semestersByYear[year] ?? [];

          for (const sec of sections) {
            const storedSection = formatStoredClassSection(normProg, sec);

            // Do not create unnecessary demonstration faculty accounts (DEMO-EXP-FAC-*).
            // Assign null so timetable records can be mapped to existing authorised faculty without inventing identities.
            const facId: string | null = null;
            const facName = 'To Be Assigned (Dept Faculty)';

            const thisSectionSlotSeed = sectionGlobalIdx;
            sectionGlobalIdx += 1;

            for (const sem of sems) {
              const progAlias = normProg === 'B.C.A' ? 'BCA' : normProg;
              const cohortCountRow = db.prepare(`
                SELECT COUNT(*) as c FROM approved_student_roster
                WHERE academic_category = ?
                  AND (programme IN (?, ?) OR department IN (?, ?))
                  AND academic_year = ?
                  AND semester = ?
                  AND class_section = ?
                  AND COALESCE(is_fictional_sample, 0) = 0
              `).get(cat, normProg, progAlias, normProg, progAlias, year, sem, storedSection) as { c: number };

              // Guarantee at least 50 unique demonstration student records per class/section
              const targetAdd = Math.max(0, 50 - Number(cohortCountRow.c));
              for (let n = 1; n <= targetAdd; n++) {
                const roll = `EXP-${prefix}${String(pIdx).padStart(2, '0')}-Y${yearNum}-S${sem}-${sec}-${String(n).padStart(2, '0')}`;
                if (existingRollNumbers.has(roll.toUpperCase())) continue;
                const rosterId = `ROSTER-${roll}`;
                const fullName = nextUniqueStudentName();
                const isHostel = n % 17 === 0 ? 1 : 0;
                const res = insRoster.run(
                  rosterId,
                  fullName,
                  roll,
                  normProg,
                  normProg,
                  cat,
                  year,
                  sem,
                  storedSection,
                  isHostel,
                  now
                );
                if (Number(res.changes) > 0) {
                  existingRollNumbers.add(roll.toUpperCase());
                  studentsInserted += 1;
                }
              }

              // 3. Seed clash-free connected demonstration timetable rows for this (programme, year, sem, section)
              const semSubjs = subjectsBySemester.get(sem) ?? [];
              const cycle = getSemesterCycle(sem);
              const dateMap = cycle === 'Odd' ? ODD_DAY_DATES : EVEN_DAY_DATES;

              // Pick up to 5 subjects across Day 1..Day 5 (always including at least 1 Practical/Lab if present)
              const practicalSubj = semSubjs.find((x) => x.paperClassification === 'Practical');
              const theorySubjs = semSubjs.filter((x) => x.id !== practicalSubj?.id);
              const scheduleSubjects = [
                ...theorySubjs.slice(0, practicalSubj ? 4 : 5),
                ...(practicalSubj ? [practicalSubj] : []),
              ];

              scheduleSubjects.forEach((subj, idx) => {
                // Distribute across Day 1..Day 5 and rotate period slots so campus concurrency stays low & zero clashes
                const dayIdx = (thisSectionSlotSeed + idx) % DAY_ORDERS.length;
                const dayOrder = DAY_ORDERS[dayIdx];
                const eventDate = dateMap[dayOrder];
                const isLabOrPractical = subj.paperClassification === 'Practical' || subj.subjectType === 'Laboratory';
                const ttCategory = isLabOrPractical ? 'Laboratory' : 'Regular Class';

                // Choose a valid time slot inside the shift definition (strictly avoiding breaks!)
                const candidateSlots = isLabOrPractical
                  ? [
                      ...shift.labDoubleSlots.map((s) => ({ startTime: s.startTime, endTime: s.endTime })),
                      ...shift.periods.map((s) => ({ startTime: s.startTime, endTime: s.endTime })),
                    ]
                  : shift.periods.map((s) => ({ startTime: s.startTime, endTime: s.endTime }));

                const preferredOffset = (thisSectionSlotSeed + idx) % candidateSlots.length;
                let chosenStart = candidateSlots[preferredOffset].startTime;
                let chosenEnd = candidateSlots[preferredOffset].endTime;
                let chosenVenue = '';
                let chosenLabDetails: string | null = null;

                const venuePool = isLabOrPractical ? labs : classrooms;
                let placed = false;

                // Try slots & real campus rooms until completely conflict-free (date + day_order + faculty + room + section)
                for (let sTry = 0; sTry < candidateSlots.length && !placed; sTry++) {
                  const cand = candidateSlots[(preferredOffset + sTry) % candidateSlots.length];
                  const sMin = parseTimeToMinutes(cand.startTime)!;
                  const eMin = parseTimeToMinutes(cand.endTime)!;
                  const slot: [number, number] = [sMin, eMin];

                  const facDateKey = `${eventDate}|${facId}`;
                  const facDayKey = `${cycle}|${dayOrder}|${facId}`;
                  const secDateKey = `${eventDate}|${normProg}|${year}|${storedSection}`;
                  if (
                    !isFree(facultyBooked, facDateKey, slot) ||
                    !isFree(facultyBooked, facDayKey, slot) ||
                    !isFree(sectionBooked, secDateKey, slot)
                  ) {
                    continue;
                  }

                  const startVCursor = isLabOrPractical ? labCursor : classCursor;
                  for (let vTry = 0; vTry < venuePool.length; vTry++) {
                    const room = venuePool[(startVCursor + vTry) % venuePool.length];
                    const rKeyDate = `${eventDate}|${room.room_name.toLowerCase()}`;
                    const rKeyCycleDay = `${cycle}|${dayOrder}|${room.room_name.toLowerCase()}`;
                    if (isFree(venueBooked, rKeyDate, slot) && isFree(venueBooked, rKeyCycleDay, slot)) {
                      chosenStart = cand.startTime;
                      chosenEnd = cand.endTime;
                      chosenVenue = room.room_name;
                      chosenLabDetails = isLabOrPractical ? `${room.block} · Laboratory (${subj.subjectType})` : null;
                      markBooked(venueBooked, rKeyDate, slot);
                      markBooked(venueBooked, rKeyCycleDay, slot);
                      markBooked(facultyBooked, facDateKey, slot);
                      markBooked(facultyBooked, facDayKey, slot);
                      markBooked(sectionBooked, secDateKey, slot);
                      if (isLabOrPractical) labCursor = (startVCursor + vTry + 1) % labs.length;
                      else classCursor = (startVCursor + vTry + 1) % classrooms.length;
                      placed = true;
                      break;
                    }
                  }
                }

                // Fallback: try other days in the same cycle if preferred day was full
                if (!placed) {
                  for (let dTry = 0; dTry < DAY_ORDERS.length && !placed; dTry++) {
                    const altDay = DAY_ORDERS[(dayIdx + dTry) % DAY_ORDERS.length];
                    const altDate = dateMap[altDay];
                    for (const cand of candidateSlots) {
                      const slot: [number, number] = [parseTimeToMinutes(cand.startTime)!, parseTimeToMinutes(cand.endTime)!];
                      const facDateKey = `${altDate}|${facId}`;
                      const facDayKey = `${cycle}|${altDay}|${facId}`;
                      const secDateKey = `${altDate}|${normProg}|${year}|${storedSection}`;
                      if (
                        !isFree(facultyBooked, facDateKey, slot) ||
                        !isFree(facultyBooked, facDayKey, slot) ||
                        !isFree(sectionBooked, secDateKey, slot)
                      ) continue;
                      for (const room of venuePool) {
                        const rKeyDate = `${altDate}|${room.room_name.toLowerCase()}`;
                        const rKeyCycleDay = `${cycle}|${altDay}|${room.room_name.toLowerCase()}`;
                        if (isFree(venueBooked, rKeyDate, slot) && isFree(venueBooked, rKeyCycleDay, slot)) {
                          chosenStart = cand.startTime;
                          chosenEnd = cand.endTime;
                          chosenVenue = room.room_name;
                          chosenLabDetails = isLabOrPractical ? `${room.block} · Laboratory (${subj.subjectType})` : null;
                          markBooked(venueBooked, rKeyDate, slot);
                          markBooked(venueBooked, rKeyCycleDay, slot);
                          markBooked(facultyBooked, facDateKey, slot);
                          markBooked(facultyBooked, facDayKey, slot);
                          markBooked(sectionBooked, secDateKey, slot);
                          placed = true;

                          const ttId = `TT-EXP-${prefix}${String(pIdx).padStart(2, '0')}-Y${yearNum}-S${sem}-${sec}-${idx + 1}`;
                          const desc = `${subj.subjectCode ? `[${subj.subjectCode}] ` : ''}${subj.subjectType} · Sem ${sem} · ${shift.shiftCode} (Demonstration record)`;
                          const tInfo = insTimetable.run(
                            ttId,
                            normProg,
                            cat,
                            normProg,
                            year,
                            sem,
                            storedSection,
                            shift.shiftCode,
                            subj.subjectName,
                            desc,
                            ttCategory,
                            subj.id,
                            facId,
                            facName,
                            altDate,
                            altDay,
                            chosenStart,
                            chosenEnd,
                            chosenVenue,
                            chosenLabDetails,
                            subj.curriculumSource,
                            now
                          );
                          if (Number(tInfo.changes) > 0) timetableInserted += 1;
                          break;
                        }
                      }
                      if (placed) break;
                    }
                  }
                  return;
                }

                const ttId = `TT-EXP-${prefix}${String(pIdx).padStart(2, '0')}-Y${yearNum}-S${sem}-${sec}-${idx + 1}`;
                const desc = `${subj.subjectCode ? `[${subj.subjectCode}] ` : ''}${subj.subjectType} · Sem ${sem} · ${shift.shiftCode} (Demonstration record)`;
                const tInfo = insTimetable.run(
                  ttId,
                  normProg,
                  cat,
                  normProg,
                  year,
                  sem,
                  storedSection,
                  shift.shiftCode,
                  subj.subjectName,
                  desc,
                  ttCategory,
                  subj.id,
                  facId,
                  facName,
                  eventDate,
                  dayOrder,
                  chosenStart,
                  chosenEnd,
                  chosenVenue,
                  chosenLabDetails,
                  subj.curriculumSource,
                  now
                );
                if (Number(tInfo.changes) > 0) timetableInserted += 1;
              });
            }
          }
        }
      });
    }

    db.prepare(`
      INSERT INTO app_settings (key, value, updated_at) VALUES ('migration_v8_multidept_expansion_done', '1', ?)
      ON CONFLICT(key) DO UPDATE SET value = '1', updated_at = excluded.updated_at
    `).run(now);

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return {
    skipped: false,
    studentsInserted,
    subjectsInserted,
    facultyInserted,
    timetableInserted,
    programmesCovered: 63,
  };
}

export interface FacultyCleanupSummary {
  skipped: boolean;
  demoFacultyFound: number;
  demoFacultyDeleted: number;
  timetableReassigned: number;
  timetableUnassigned: number;
  reassignedBreakdown: Record<string, number>;
}

/**
 * Removes DEMO-EXP-FAC-001 through DEMO-EXP-FAC-151 safely from users.
 * - Reassigns timetable entries ONLY to existing authorised faculty in the exact matching department
 *   when there is zero timing conflict across (cycle, day_order, time) and event_date.
 * - Never invents faculty identities or assigns faculty across unrelated departments.
 * - Sets faculty_id = NULL and faculty_name = 'To Be Assigned (Dept Faculty)' for entries with no
 *   matching/free existing faculty so all timetable entries are preserved without orphaned references.
 */
export function cleanupDemoExpansionFaculty(): FacultyCleanupSummary {
  const existingExp = db
    .prepare(`SELECT id FROM users WHERE id LIKE 'DEMO-EXP-FAC-%' OR login_id LIKE 'DEMO-EXP-FAC-%' ORDER BY id`)
    .all() as Array<{ id: string }>;

  const flag = db
    .prepare(`SELECT value FROM app_settings WHERE key = 'migration_v9_remove_demo_exp_faculty_done'`)
    .get() as { value: string } | undefined;

  const remainingTtRefs = Number(
    (db.prepare(`SELECT COUNT(*) as c FROM timetable_records WHERE faculty_id LIKE 'DEMO-EXP-FAC-%' OR substitution_faculty_id LIKE 'DEMO-EXP-FAC-%'`).get() as { c: number })?.c ?? 0
  );

  if (flag?.value === '1' && existingExp.length === 0 && remainingTtRefs === 0) {
    return {
      skipped: true,
      demoFacultyFound: 0,
      demoFacultyDeleted: 0,
      timetableReassigned: 0,
      timetableUnassigned: 0,
      reassignedBreakdown: {},
    };
  }

  const now = new Date().toISOString();

  // Verified existing authorised faculty candidates grouped strictly by matching department
  const existingAuthFaculty = db
    .prepare(`SELECT id, full_name, base_role, department FROM users WHERE id IN ('DEMO-FAC-001', 'DEMO-HOD-001', 'DEMO-LAB-001', 'DEMO-FAC-003', 'DEMO-FAC-004') AND is_active = 1`)
    .all() as Array<{ id: string; full_name: string; base_role: string; department: string }>;
  const facById = new Map(existingAuthFaculty.map((f) => [f.id, f]));

  const CS_PROGRAMMES = new Set([
    'B.Sc. (Computer Science)',
    'B.Sc (Computer Science)',
    'M.Sc. (Computer Science)',
    'M.Phil. Computer Science',
    'Computer Science (Full Time and Part Time)',
  ]);
  const COMMERCE_PROGRAMMES = new Set([
    'B.Com. (General)',
    'M.Com',
    'M.Phil. (Commerce)',
    'Commerce (Full Time and Part Time)',
  ]);

  // Seed occupied slots from non-DEMO-EXP-FAC timetable rows so reassignments never create clashes
  const occupiedSlots = new Map<string, Array<{ eventDate: string; cycle: string; dayOrder: string; startTime: string; endTime: string }>>();
  const markOccupied = (facId: string, eventDate: string, cycle: string, dayOrder: string, startTime: string, endTime: string) => {
    const arr = occupiedSlots.get(facId) ?? [];
    arr.push({ eventDate, cycle, dayOrder, startTime, endTime });
    occupiedSlots.set(facId, arr);
  };
  const isBusy = (facId: string, eventDate: string, cycle: string, dayOrder: string, startTime: string, endTime: string) => {
    const arr = occupiedSlots.get(facId);
    if (!arr) return false;
    return arr.some((s) => {
      const timeOverlap = startTime < s.endTime && endTime > s.startTime;
      if (!timeOverlap) return false;
      return s.eventDate === eventDate || (s.cycle === cycle && s.dayOrder === dayOrder);
    });
  };

  const keptTtRows = db
    .prepare(`SELECT faculty_id, substitution_faculty_id, semester, event_date, day_order, start_time, end_time FROM timetable_records WHERE (faculty_id IS NOT NULL AND faculty_id NOT LIKE 'DEMO-EXP-FAC-%')`)
    .all() as Array<Record<string, unknown>>;

  for (const r of keptTtRows) {
    const cyc = getSemesterCycle(r.semester ? String(r.semester) : 'I');
    if (r.faculty_id) {
      markOccupied(String(r.faculty_id), String(r.event_date), cyc, String(r.day_order), String(r.start_time), String(r.end_time));
    }
    if (r.substitution_faculty_id && !String(r.substitution_faculty_id).startsWith('DEMO-EXP-FAC-')) {
      markOccupied(String(r.substitution_faculty_id), String(r.event_date), cyc, String(r.day_order), String(r.start_time), String(r.end_time));
    }
  }

  let timetableReassigned = 0;
  let timetableUnassigned = 0;
  const reassignedBreakdown: Record<string, number> = {};
  let demoFacultyDeleted = 0;

  db.exec('BEGIN');
  try {
    const affectedRows = db
      .prepare(`SELECT id, programme, department, semester, category, event_date, day_order, start_time, end_time FROM timetable_records WHERE faculty_id LIKE 'DEMO-EXP-FAC-%' ORDER BY id`)
      .all() as Array<Record<string, unknown>>;

    const updateTt = db.prepare(`UPDATE timetable_records SET faculty_id = ?, faculty_name = ?, updated_at = ? WHERE id = ?`);

    for (const r of affectedRows) {
      const prog = String(r.programme || r.department || '');
      const cat = String(r.category || '');
      const cyc = getSemesterCycle(r.semester ? String(r.semester) : 'I');
      const eDate = String(r.event_date);
      const dOrder = String(r.day_order);
      const sTime = String(r.start_time);
      const eTime = String(r.end_time);

      let candidateIds: string[] = [];
      if (prog === 'B.C.A' || prog === 'BCA') {
        candidateIds = cat === 'Laboratory'
          ? ['DEMO-LAB-001', 'DEMO-FAC-001', 'DEMO-HOD-001']
          : ['DEMO-FAC-001', 'DEMO-HOD-001'];
      } else if (CS_PROGRAMMES.has(prog)) {
        candidateIds = ['DEMO-FAC-003'];
      } else if (COMMERCE_PROGRAMMES.has(prog)) {
        candidateIds = ['DEMO-FAC-004'];
      }

      let assigned: { id: string; full_name: string } | null = null;
      for (const cid of candidateIds) {
        const fac = facById.get(cid);
        if (!fac) continue;
        if (!isBusy(cid, eDate, cyc, dOrder, sTime, eTime)) {
          assigned = fac;
          break;
        }
      }

      if (assigned) {
        updateTt.run(assigned.id, assigned.full_name, now, String(r.id));
        markOccupied(assigned.id, eDate, cyc, dOrder, sTime, eTime);
        timetableReassigned += 1;
        reassignedBreakdown[assigned.id] = (reassignedBreakdown[assigned.id] ?? 0) + 1;
      } else {
        updateTt.run(null, 'To Be Assigned (Dept Faculty)', now, String(r.id));
        timetableUnassigned += 1;
      }
    }

    // Clear any stray substitution references just in case
    db.prepare(`UPDATE timetable_records SET substitution_faculty_id = NULL, substitution_faculty_name = NULL, updated_at = ? WHERE substitution_faculty_id LIKE 'DEMO-EXP-FAC-%'`).run(now);

    // Delete ONLY the DEMO-EXP-FAC-* profiles from users
    const delInfo = db
      .prepare(`DELETE FROM users WHERE id LIKE 'DEMO-EXP-FAC-%' AND login_id LIKE 'DEMO-EXP-FAC-%'`)
      .run();
    demoFacultyDeleted = Number(delInfo.changes);

    db.prepare(`
      INSERT INTO app_settings (key, value, updated_at) VALUES ('migration_v9_remove_demo_exp_faculty_done', '1', ?)
      ON CONFLICT(key) DO UPDATE SET value = '1', updated_at = excluded.updated_at
    `).run(now);

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return {
    skipped: false,
    demoFacultyFound: existingExp.length,
    demoFacultyDeleted,
    timetableReassigned,
    timetableUnassigned,
    reassignedBreakdown,
  };
}
