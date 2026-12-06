// Brainrot Tax — Built-in bank of 15 tricky CS multiple-choice questions
// Categories: Data Structures (5), Operating Systems (5), Python/JS Output (5)

window.BRAINROT_QUESTIONS = [
  // --- Data Structures (5) ---
  {
    id: "ds-1",
    category: "Data Structures",
    prompt: "What is the tightest worst-case time complexity of building a binary max-heap from an unsorted array of n elements using Floyd's bottom-up heapify?",
    options: [
      "O(n)",
      "O(n log n)",
      "O(log n)",
      "O(n^2)"
    ],
    answerIndex: 0,
    explanation: "Most nodes sit near the bottom of the heap and sift down only a few levels. Summing work across all heights yields a convergent series bounded by O(n)."
  },
  {
    id: "ds-2",
    category: "Data Structures",
    prompt: "What is the time complexity of inserting n already-sorted elements one by one into an initially empty, standard (unbalanced) Binary Search Tree?",
    options: [
      "O(n)",
      "O(n log n)",
      "O(n^2)",
      "O(log n)"
    ],
    answerIndex: 2,
    explanation: "Sorted insertions degenerate an unbalanced BST into a linked list of height n, costing 1 + 2 + ... + n = O(n^2) total time."
  },
  {
    id: "ds-3",
    category: "Data Structures",
    prompt: "A dynamic array doubles its capacity whenever it runs out of space. What is the amortized time complexity of a single append operation?",
    options: [
      "O(log n)",
      "O(1)",
      "O(n)",
      "O(n log n)"
    ],
    answerIndex: 1,
    explanation: "Resizing copies 1 + 2 + 4 + ... + n = O(n) elements across n appends, which averages out to O(1) amortized time per append."
  },
  {
    id: "ds-4",
    category: "Data Structures",
    prompt: "Which sorting algorithm is NOT stable in its standard in-place implementation?",
    options: [
      "Insertion Sort",
      "Merge Sort",
      "Bubble Sort",
      "Heapsort"
    ],
    answerIndex: 3,
    explanation: "Heapsort swaps the root with the last element and sifts down across arbitrary distances, which can reorder equal elements."
  },
  {
    id: "ds-5",
    category: "Data Structures",
    prompt: "In a hash table using open addressing (linear probing), why can't deleting a key simply reset its bucket to 'empty'?",
    options: [
      "It breaks the hash function's determinism",
      "It can prematurely stop probe chains for other keys that collided there",
      "It causes the load factor to exceed 1.0",
      "It forces an immediate O(n^2) rehash"
    ],
    answerIndex: 1,
    explanation: "Lookups stop when they hit an empty slot. Deleting without a tombstone marker can hide keys placed further along the same probe sequence."
  },

  // --- Operating Systems (5) ---
  {
    id: "os-1",
    category: "Operating Systems",
    prompt: "A single process executes three consecutive fork() calls with no errors:",
    code: "fork();\nfork();\nfork();",
    options: [
      "3 processes total",
      "4 processes total",
      "6 processes total",
      "8 processes total"
    ],
    answerIndex: 3,
    explanation: "Each fork() doubles the number of active processes. Three consecutive calls yield 2^3 = 8 total processes (1 original + 7 descendants)."
  },
  {
    id: "os-2",
    category: "Operating Systems",
    prompt: "What directly causes thrashing in a demand-paged virtual memory system?",
    options: [
      "Too many CPU cores competing for L1 cache",
      "Active processes' combined working sets exceed physical RAM, causing constant page faults",
      "A process creating too many zombie child processes",
      "Disk fragmentation slowing down sequential file reads"
    ],
    answerIndex: 1,
    explanation: "When RAM cannot hold active working sets, pages are evicted right before they are needed again, so the OS spends almost all its time swapping."
  },
  {
    id: "os-3",
    category: "Operating Systems",
    prompt: "Which of the following is NOT one of the four Coffman conditions necessary for deadlock?",
    options: [
      "Mutual Exclusion",
      "Hold and Wait",
      "Preemption",
      "Circular Wait"
    ],
    answerIndex: 2,
    explanation: "Deadlock requires NO Preemption (resources cannot be forcibly taken away). Allowing preemption actually prevents deadlock."
  },
  {
    id: "os-4",
    category: "Operating Systems",
    prompt: "Within the same process, what do two OS threads share versus keep private?",
    options: [
      "Share heap & address space; each has its own stack and registers",
      "Share stack & registers; each has its own heap",
      "Share everything including stack and program counter",
      "Share nothing; all memory is copy-on-write"
    ],
    answerIndex: 0,
    explanation: "Threads in a process share virtual memory (code, heap, globals, file descriptors) while maintaining separate execution stacks and CPU register states."
  },
  {
    id: "os-5",
    category: "Operating Systems",
    prompt: "A TLB miss occurs for a valid virtual page that is already resident in physical RAM. What happens next?",
    options: [
      "A hard page fault triggers a disk read",
      "The process is terminated with SIGSEGV",
      "The page table in RAM is walked, the TLB is updated, and access retries",
      "The CPU flushes all caches and performs a context switch"
    ],
    answerIndex: 2,
    explanation: "A TLB miss is just a translation-cache miss. Since the page is already in RAM, walking the page table resolves it without any disk I/O."
  },

  // --- Python / JS Output Prediction (5) ---
  {
    id: "code-1",
    category: "Python Output",
    prompt: "What does this Python snippet print?",
    code: "def add(x, lst=[]):\n    lst.append(x)\n    return lst\n\nprint(add(1), add(2))",
    options: [
      "[1] [2]",
      "[1] [1, 2]",
      "[1, 2] [1, 2]",
      "TypeError"
    ],
    answerIndex: 2,
    explanation: "Default list arguments are created once at function definition. Both add(1) and add(2) return the exact same list object, which is [1, 2] by the time print() runs."
  },
  {
    id: "code-2",
    category: "Python Output",
    prompt: "What does this Python snippet print?",
    code: "funcs = [lambda: i for i in range(3)]\nprint([f() for f in funcs])",
    options: [
      "[0, 1, 2]",
      "[2, 2, 2]",
      "[3, 3, 3]",
      "NameError"
    ],
    answerIndex: 1,
    explanation: "Python closures are late-binding: all three lambdas capture the loop variable i by reference, whose final value after the loop is 2."
  },
  {
    id: "code-3",
    category: "JavaScript Output",
    prompt: "In what order are the letters logged to the console?",
    code: "console.log('A');\nsetTimeout(() => console.log('B'), 0);\nPromise.resolve().then(() => console.log('C'));\nconsole.log('D');",
    options: [
      "A, B, C, D",
      "A, D, B, C",
      "A, D, C, B",
      "A, C, D, B"
    ],
    answerIndex: 2,
    explanation: "Synchronous code runs first (A, D), then the microtask queue drains (Promise -> C), and only then does the next macrotask run (setTimeout -> B)."
  },
  {
    id: "code-4",
    category: "JavaScript Output",
    prompt: "What does this JavaScript snippet log?",
    code: "console.log([] == ![], typeof null);",
    options: [
      "false 'null'",
      "true 'null'",
      "false 'object'",
      "true 'object'"
    ],
    answerIndex: 3,
    explanation: "![] is false (0), and [] coerces to '' (0), so [] == ![] is true. Meanwhile, typeof null === 'object' is a famous historical JS quirk."
  },
  {
    id: "code-5",
    category: "JavaScript Output",
    prompt: "What does this JavaScript loop log?",
    code: "for (var i = 0; i < 3; i++) {\n  setTimeout(() => console.log(i), 0);\n}",
    options: [
      "0, 1, 2",
      "1, 2, 3",
      "2, 2, 2",
      "3, 3, 3"
    ],
    answerIndex: 3,
    explanation: "var is function-scoped, not block-scoped. By the time the setTimeout callbacks run, the loop has finished and the single shared i is 3."
  }
];
