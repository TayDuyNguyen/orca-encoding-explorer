/**
 * Table-driven syntax highlighting for many languages: one generic tokenizer reads a language's
 * definition (keywords, comments, strings), and three small tokenizers cover markup, Markdown and
 * diffs. Each line is tokenized on its own; the only state carried to the next line is an open
 * block comment, multi-line string, tag or code fence, kept in one byte (`lineStates`).
 */
import type { Token, TokenType } from './highlight'

export type LangDef = {
  id: string
  label: string
  group: string
  /** File extensions (lower case, no dot) and whole file names (lower case) that select it. */
  exts?: string[]
  names?: string[]
  keywords?: string
  types?: string
  /** Literals such as true / false / null, shown like numbers. */
  constants?: string
  /** Keywords are case-insensitive. */
  ci?: boolean
  /** Line comment markers anywhere on a line, and markers valid only at the start of a line. */
  line?: string[]
  lineAtStart?: string[]
  /** Comment words such as REM, matched as a whole word. */
  lineWord?: string[]
  block?: Array<[string, string]>
  strings?: string[]
  multi?: Array<[string, string]>
  /** Backslash escapes inside strings (default true); doubled quotes escape instead when set. */
  noEscape?: boolean
  doubled?: boolean
  /** Extra identifier characters, e.g. `-` for CSS or Lisp, `?!` for Ruby. */
  identExtra?: string
  /** Characters that start a variable: `$` (PHP, shell), `@` (Ruby). */
  sigils?: string
  /** `#directive` at the start of a line (C preprocessor). */
  preproc?: boolean
  /** `@name` annotations / decorators. */
  decorators?: boolean
  /** A name or string followed by `:` is a key (YAML, JSON). */
  keyColon?: boolean
  kind?: 'markup' | 'markdown' | 'diff'
}

const C_LIKE = { line: ['//'], block: [['/*', '*/']] as Array<[string, string]>, strings: ['"', "'"] }
const HASH = { line: ['#'], strings: ['"', "'"] }

export const LANG_DEFS: LangDef[] = [
  // Web
  { id: 'html', label: 'HTML', group: 'Web', kind: 'markup', exts: ['html', 'htm', 'xhtml', 'shtml', 'vue', 'svelte', 'cshtml', 'vbhtml', 'razor', 'jsp', 'asp', 'aspx', 'ascx', 'master', 'twig', 'hbs', 'ejs', 'erb'] },
  { id: 'xml', label: 'XML / SVG', group: 'Web', kind: 'markup', exts: ['xml', 'xsd', 'xsl', 'xslt', 'svg', 'plist', 'config', 'resx', 'csproj', 'vbproj', 'vcxproj', 'props', 'targets', 'wsdl', 'xaml', 'nuspec', 'pom', 'rss', 'atom', 'manifest', 'storyboard', 'xib', 'tld', 'dtd'] },
  {
    id: 'css', label: 'CSS', group: 'Web', exts: ['css'], block: [['/*', '*/']], strings: ['"', "'"], identExtra: '-', decorators: true,
    keywords: 'important media import charset font-face keyframes supports layer container from to and not only inherit initial unset revert',
    keyColon: true
  },
  {
    id: 'scss', label: 'SCSS / Sass / Less', group: 'Web', exts: ['scss', 'sass', 'less', 'styl'], ...C_LIKE, identExtra: '-', sigils: '$', decorators: true,
    keywords: 'mixin include extend if else each for while function return import use forward media important from to through in and or not',
    keyColon: true
  },
  {
    id: 'javascript', label: 'JavaScript', group: 'Web', exts: ['js', 'mjs', 'cjs', 'jsx', 'es6', 'gs'], ...C_LIKE, multi: [['`', '`']], sigils: '', identExtra: '$', decorators: true,
    keywords: 'break case catch class const continue debugger default delete do else export extends finally for function if import in instanceof let new of return static super switch this throw try typeof var void while with yield async await get set from as',
    constants: 'true false null undefined NaN Infinity'
  },
  {
    id: 'typescript', label: 'TypeScript', group: 'Web', exts: ['ts', 'tsx', 'mts', 'cts'], ...C_LIKE, multi: [['`', '`']], identExtra: '$', decorators: true,
    keywords: 'abstract as asserts async await break case catch class const continue debugger declare default delete do else enum export extends finally for from function get if implements import in infer instanceof interface is keyof let module namespace new of override private protected public readonly return satisfies set static super switch this throw try type typeof unique var void while with yield',
    types: 'any bigint boolean never number object string symbol unknown void Array Promise Record Partial Readonly Map Set',
    constants: 'true false null undefined NaN Infinity'
  },
  { id: 'json', label: 'JSON', group: 'Web', exts: ['json', 'jsonc', 'json5', 'webmanifest', 'har', 'babelrc', 'eslintrc', 'prettierrc'], names: ['composer.lock', 'package-lock.json'], ...C_LIKE, strings: ['"'], keyColon: true, constants: 'true false null' },
  {
    id: 'php', label: 'PHP', group: 'Web', exts: ['php', 'phtml', 'php3', 'php4', 'php5', 'phps', 'inc'], line: ['//', '#'], block: [['/*', '*/']], strings: ['"', "'", '`'], sigils: '$', decorators: true, ci: true,
    keywords: 'abstract and array as break callable case catch class clone const continue declare default do echo else elseif empty enddeclare endfor endforeach endif endswitch endwhile enum eval exit extends final finally fn for foreach function global goto if implements include include_once instanceof insteadof interface isset list match namespace new or print private protected public readonly require require_once return static switch throw trait try unset use var while xor yield php',
    types: 'int float bool string void mixed never object iterable self parent',
    constants: 'true false null'
  },
  { id: 'graphql', label: 'GraphQL', group: 'Web', exts: ['graphql', 'gql'], ...HASH, multi: [['"""', '"""']], sigils: '$', decorators: true, keywords: 'query mutation subscription fragment on type interface union enum input scalar schema extend implements directive', types: 'Int Float String Boolean ID', constants: 'true false null' },

  // Systems / compiled
  {
    id: 'c', label: 'C', group: 'C family', exts: ['c', 'h'], ...C_LIKE, preproc: true,
    keywords: 'auto break case const continue default do else enum extern for goto if inline register restrict return sizeof static struct switch typedef union volatile while _Alignas _Alignof _Atomic _Bool _Generic _Noreturn _Static_assert _Thread_local',
    types: 'char double float int long short signed unsigned void size_t ssize_t int8_t int16_t int32_t int64_t uint8_t uint16_t uint32_t uint64_t bool FILE',
    constants: 'NULL true false'
  },
  {
    id: 'cpp', label: 'C++', group: 'C family', exts: ['cpp', 'cc', 'cxx', 'c++', 'hpp', 'hh', 'hxx', 'h++', 'ino', 'ipp', 'tpp', 'cu'], ...C_LIKE, preproc: true,
    keywords: 'alignas alignof and asm auto break case catch class const consteval constexpr constinit const_cast continue co_await co_return co_yield decltype default delete do dynamic_cast else enum explicit export extern for friend goto if inline mutable namespace new noexcept not operator or private protected public register reinterpret_cast requires return sizeof static static_assert static_cast struct switch template this thread_local throw try typedef typeid typename union using virtual volatile while concept override final',
    types: 'bool char char8_t char16_t char32_t double float int long short signed unsigned void wchar_t size_t string vector map set unique_ptr shared_ptr std auto',
    constants: 'true false nullptr NULL'
  },
  {
    id: 'csharp', label: 'C#', group: 'C family', exts: ['cs', 'csx'], ...C_LIKE, multi: [['@"', '"'], ['"""', '"""']], preproc: true,
    keywords: 'abstract as base break case catch checked class const continue default delegate do else enum event explicit extern finally fixed for foreach goto if implicit in interface internal is lock namespace new operator out override params private protected public readonly ref return sealed sizeof stackalloc static struct switch this throw try typeof unchecked unsafe using virtual volatile while async await var dynamic get set init record when where yield nameof partial global value with required',
    types: 'bool byte char decimal double float int long object sbyte short string uint ulong ushort void nint nuint DateTime Task List Dictionary',
    constants: 'true false null'
  },
  {
    id: 'java', label: 'Java', group: 'C family', exts: ['java', 'jav'], ...C_LIKE, multi: [['"""', '"""']], decorators: true,
    keywords: 'abstract assert break case catch class const continue default do else enum extends final finally for goto if implements import instanceof interface native new package private protected public return static strictfp super switch synchronized this throw throws transient try volatile while var record sealed permits yield non-sealed',
    types: 'boolean byte char double float int long short void String Integer Long Object List Map',
    constants: 'true false null'
  },
  {
    id: 'kotlin', label: 'Kotlin', group: 'C family', exts: ['kt', 'kts'], ...C_LIKE, multi: [['"""', '"""']], decorators: true,
    keywords: 'as break class continue do else for fun if in interface is object package return super this throw try typealias typeof val var when while by catch constructor delegate dynamic field file finally get import init param property receiver set setparam where actual abstract annotation companion const crossinline data enum expect external final infix inline inner internal lateinit noinline open operator out override private protected public reified sealed suspend tailrec vararg',
    types: 'Any Boolean Byte Char Double Float Int Long Nothing Short String Unit List Map',
    constants: 'true false null'
  },
  {
    id: 'scala', label: 'Scala', group: 'C family', exts: ['scala', 'sc', 'sbt'], ...C_LIKE, multi: [['"""', '"""']], decorators: true,
    keywords: 'abstract case catch class def do else extends final finally for forSome if implicit import lazy match new object override package private protected return sealed super this throw trait try type val var while with yield given using enum then export',
    types: 'Any AnyRef AnyVal Boolean Byte Char Double Float Int Long Nothing Short String Unit',
    constants: 'true false null'
  },
  {
    id: 'go', label: 'Go', group: 'C family', exts: ['go'], ...C_LIKE, multi: [['`', '`']],
    keywords: 'break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var',
    types: 'bool byte complex64 complex128 error float32 float64 int int8 int16 int32 int64 rune string uint uint8 uint16 uint32 uint64 uintptr any',
    constants: 'true false nil iota'
  },
  {
    id: 'rust', label: 'Rust', group: 'C family', exts: ['rs'], ...C_LIKE, strings: ['"'], preproc: true,
    keywords: 'as async await break const continue crate dyn else enum extern fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait type unsafe use where while macro_rules',
    types: 'bool char f32 f64 i8 i16 i32 i64 i128 isize str u8 u16 u32 u64 u128 usize String Vec Option Result Box',
    constants: 'true false None Some Ok Err'
  },
  {
    id: 'swift', label: 'Swift', group: 'C family', exts: ['swift'], ...C_LIKE, multi: [['"""', '"""']], decorators: true, preproc: true,
    keywords: 'associatedtype class deinit enum extension fileprivate func import init inout internal let open operator private protocol public rethrows static struct subscript typealias var break case continue default defer do else fallthrough for guard if in repeat return switch where while as catch is super self Self throw throws try async await actor some any',
    types: 'Int Double Float Bool String Character Array Dictionary Set Optional Void',
    constants: 'true false nil'
  },
  {
    id: 'dart', label: 'Dart', group: 'C family', exts: ['dart'], ...C_LIKE, multi: [['"""', '"""'], ["'''", "'''"]], decorators: true,
    keywords: 'abstract as assert async await break case catch class const continue covariant default deferred do dynamic else enum export extends extension external factory final finally for get hide if implements import in interface is late library mixin new on operator part required rethrow return set show static super switch sync this throw try typedef var while with yield',
    types: 'int double num bool String List Map Set Future Stream void Object',
    constants: 'true false null'
  },
  {
    id: 'objc', label: 'Objective-C', group: 'C family', exts: ['m', 'mm'], ...C_LIKE, preproc: true, decorators: true,
    keywords: 'auto break case const continue default do else enum extern for goto if inline return sizeof static struct switch typedef union volatile while interface implementation end property synthesize protocol optional required self super nonatomic strong weak copy assign readonly import',
    types: 'char double float int long short signed unsigned void id BOOL NSString NSInteger NSArray NSDictionary',
    constants: 'YES NO nil NULL true false'
  },
  {
    id: 'groovy', label: 'Groovy / Gradle', group: 'C family', exts: ['groovy', 'gradle', 'gvy'], names: ['jenkinsfile'], ...C_LIKE, multi: [['"""', '"""'], ["'''", "'''"]], decorators: true, sigils: '$',
    keywords: 'abstract as assert break case catch class const continue def default do else enum extends final finally for goto if implements import in instanceof interface new package private protected public return static super switch this throw throws trait try var while',
    constants: 'true false null'
  },
  {
    id: 'zig', label: 'Zig', group: 'C family', exts: ['zig'], line: ['//'], strings: ['"', "'"], decorators: true,
    keywords: 'addrspace align allowzero and anyframe anytype asm async await break callconv catch comptime const continue defer else enum errdefer error export extern fn for if inline noalias nosuspend noinline opaque or orelse packed pub resume return linksection struct suspend switch test threadlocal try union unreachable usingnamespace var volatile while',
    types: 'i8 u8 i16 u16 i32 u32 i64 u64 isize usize f32 f64 bool void type anyerror',
    constants: 'true false null undefined'
  },

  // Scripting
  {
    id: 'python', label: 'Python', group: 'Scripting', exts: ['py', 'pyw', 'pyi', 'pyx', 'pxd', 'gyp', 'bzl', 'rpy'], names: ['sconstruct', 'build', 'workspace'], ...HASH, multi: [['"""', '"""'], ["'''", "'''"]], decorators: true,
    keywords: 'and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case self cls print',
    types: 'int float str bool bytes list dict set tuple object type',
    constants: 'True False None'
  },
  {
    id: 'ruby', label: 'Ruby', group: 'Scripting', exts: ['rb', 'rake', 'gemspec', 'ru', 'rbw', 'jbuilder'], names: ['gemfile', 'rakefile', 'podfile', 'vagrantfile', 'guardfile', 'capfile'], ...HASH, block: [['=begin', '=end']], strings: ['"', "'", '`'], identExtra: '?!', sigils: '@$',
    keywords: 'BEGIN END alias and begin break case class def defined do else elsif end ensure for if in module next not or redo rescue retry return self super then undef unless until when while yield require require_relative include extend attr_accessor attr_reader attr_writer private protected public lambda proc puts',
    constants: 'true false nil'
  },
  {
    id: 'perl', label: 'Perl', group: 'Scripting', exts: ['pl', 'pm', 'pod', 't', 'cgi'], ...HASH, sigils: '$@%',
    keywords: 'if elsif else unless while until for foreach do last next redo return sub my our local use no package require BEGIN END print printf say die warn eval defined undef ref bless qw and or not eq ne lt gt le ge cmp',
    constants: '__FILE__ __LINE__ __PACKAGE__ __DATA__ __END__'
  },
  {
    id: 'lua', label: 'Lua', group: 'Scripting', exts: ['lua', 'luau'], line: ['--'], block: [['--[[', ']]']], strings: ['"', "'"], multi: [['[[', ']]']],
    keywords: 'and break do else elseif end for function goto if in local not or repeat return then until while',
    constants: 'true false nil'
  },
  {
    id: 'shell', label: 'Shell / Bash', group: 'Scripting', exts: ['sh', 'bash', 'zsh', 'ksh', 'csh', 'tcsh', 'fish', 'command'], names: ['.bashrc', '.zshrc', '.profile', 'configure', 'pkgbuild'], line: ['#'], strings: ['"', "'", '`'], sigils: '$', identExtra: '-',
    keywords: 'if then else elif fi case esac for select while until do done in function time coproc return exit break continue declare export local readonly typeset unset shift source alias echo printf read cd eval exec set trap test let',
    constants: 'true false'
  },
  {
    id: 'powershell', label: 'PowerShell', group: 'Scripting', exts: ['ps1', 'psm1', 'psd1', 'ps1xml'], line: ['#'], block: [['<#', '#>']], strings: ['"', "'"], multi: [['@"', '"@'], ["@'", "'@"]], sigils: '$', identExtra: '-', ci: true, noEscape: true,
    keywords: 'begin break catch class continue data define do dynamicparam else elseif end enum exit filter finally for foreach from function hidden if in param process return static switch throw trap try until using var while workflow -eq -ne -gt -ge -lt -le -like -notlike -match -notmatch -contains -notcontains -in -notin -and -or -not -xor -is -isnot -as',
    constants: '$true $false $null'
  },
  {
    id: 'batch', label: 'Batch (cmd)', group: 'Scripting', exts: ['bat', 'cmd', 'btm'], lineAtStart: ['::', '@rem'], lineWord: ['rem'], strings: ['"'], sigils: '%', ci: true, noEscape: true,
    keywords: 'echo set if else goto call exit for in do not exist defined errorlevel equ neq lss leq gtr geq setlocal endlocal shift pause cd chdir md mkdir rd rmdir del erase copy xcopy move ren type start title cls pushd popd choice timeout @echo off on'
  },
  {
    id: 'vbscript', label: 'VBScript / VBA / VB.NET', group: 'Scripting', exts: ['vbs', 'vb', 'vba', 'bas6', 'wsf', 'asa'], line: ["'"], lineWord: ['rem'], strings: ['"'], doubled: true, noEscape: true, ci: true, preproc: true,
    keywords: 'addhandler addressof alias and andalso as byref byval call case catch class const continue declare default delegate dim do each else elseif end enum erase error event exit explicit finally for friend function get global gosub goto handles if implements imports in inherits interface is isnot let lib like loop me mod module mustinherit mustoverride mybase myclass namespace new next not nothing notinheritable notoverridable of on operator option optional or orelse overloads overridable overrides paramarray partial preserve private property protected public raiseevent readonly redim removehandler resume return select set shadows shared static step stop structure sub synclock then throw to try typeof until using wend when while with withevents writeonly xor',
    types: 'boolean byte char date decimal double integer long object sbyte short single string uinteger ulong ushort variant currency',
    constants: 'true false null empty nothing'
  },
  { id: 'tcl', label: 'Tcl', group: 'Scripting', exts: ['tcl', 'tk', 'itcl'], line: ['#'], strings: ['"'], sigils: '$', keywords: 'after append array break catch close concat continue eof error eval exec exit expr for foreach format gets glob global if incr info join lappend lindex linsert list llength lrange lreplace lsearch lsort namespace open package proc puts read regexp regsub rename return set source split string switch unset uplevel upvar variable while' },
  { id: 'awk', label: 'AWK / sed', group: 'Scripting', exts: ['awk', 'sed'], ...HASH, sigils: '$', keywords: 'BEGIN END if else while for do break continue next nextfile exit return delete getline print printf function in' },
  { id: 'vim', label: 'Vim script', group: 'Scripting', exts: ['vim'], names: ['.vimrc', '_vimrc'], lineAtStart: ['"'], strings: ["'"], keywords: 'if else elseif endif for endfor while endwhile function endfunction return let unlet set call execute echo autocmd augroup map noremap nnoremap inoremap vnoremap command syntax highlight' },

  // Functional / other general-purpose
  {
    id: 'haskell', label: 'Haskell', group: 'Functional', exts: ['hs', 'lhs'], line: ['--'], block: [['{-', '-}']], strings: ['"', "'"], identExtra: "'",
    keywords: 'case class data default deriving do else foreign if import in infix infixl infixr instance let module newtype of then type where qualified as hiding forall mdo rec proc',
    types: 'Int Integer Float Double Char String Bool Maybe Either IO', constants: 'True False Nothing Just Left Right'
  },
  { id: 'fsharp', label: 'F#', group: 'Functional', exts: ['fs', 'fsi', 'fsx'], line: ['//'], block: [['(*', '*)']], strings: ['"'], multi: [['"""', '"""']], preproc: true, keywords: 'abstract and as assert base begin class default delegate do done downcast downto elif else end exception extern for fun function global if in inherit inline interface internal lazy let match member module mutable namespace new of open or override private public rec return sig static struct then to type upcast use val void when while with yield', types: 'int float string bool unit char list option seq array', constants: 'true false null None Some' },
  { id: 'ocaml', label: 'OCaml', group: 'Functional', exts: ['ml', 'mli', 'mll', 'mly'], block: [['(*', '*)']], strings: ['"'], keywords: 'and as assert begin class constraint do done downto else end exception external for fun function functor if in include inherit initializer lazy let match method module mutable new nonrec object of open or private rec sig struct then to try type val virtual when while with', types: 'int float string bool unit char list option array', constants: 'true false None Some' },
  { id: 'elixir', label: 'Elixir', group: 'Functional', exts: ['ex', 'exs', 'eex', 'heex', 'leex'], ...HASH, multi: [['"""', '"""']], identExtra: '?!', decorators: true, keywords: 'after alias and case catch cond def defp defmodule defmacro defmacrop defstruct defprotocol defimpl defdelegate defexception defguard do else end fn for if import in not or quote raise receive require rescue try unless unquote use when with', constants: 'true false nil' },
  { id: 'erlang', label: 'Erlang', group: 'Functional', exts: ['erl', 'hrl', 'escript'], names: ['rebar.config'], line: ['%'], strings: ['"'], keywords: 'after and andalso band begin bnot bor bsl bsr bxor case catch cond div end fun if let not of or orelse query receive rem try when xor module export import define record include ifdef ifndef endif', constants: 'true false undefined' },
  { id: 'clojure', label: 'Clojure / Lisp / Scheme', group: 'Functional', exts: ['clj', 'cljs', 'cljc', 'edn', 'lisp', 'lsp', 'cl', 'el', 'scm', 'ss', 'rkt', 'fnl'], line: [';'], strings: ['"'], identExtra: '-?!*+<>=/', keywords: 'def defn defn- defmacro defun defvar defparameter defonce defrecord defprotocol defmulti defmethod fn lambda let let* letrec if when unless cond case do progn loop recur ns require import use quote setq setf define begin and or not', constants: 'true false nil t' },
  { id: 'julia', label: 'Julia', group: 'Functional', exts: ['jl'], line: ['#'], block: [['#=', '=#']], strings: ['"'], multi: [['"""', '"""']], decorators: true, keywords: 'abstract baremodule begin break catch const continue do else elseif end export finally for function global if import let local macro module mutable primitive quote return struct try type using while where', types: 'Int Int64 Float64 String Bool Char Any Nothing Vector Matrix Array Dict', constants: 'true false nothing missing' },
  { id: 'r', label: 'R', group: 'Functional', exts: ['r', 'rmd'], line: ['#'], strings: ['"', "'"], identExtra: '.', keywords: 'if else repeat while function for in next break return library require', constants: 'TRUE FALSE NULL NA NaN Inf T F' },
  { id: 'matlab', label: 'MATLAB / Octave', group: 'Functional', exts: ['mat', 'octave'], line: ['%'], block: [['%{', '%}']], strings: ["'", '"'], doubled: true, noEscape: true, keywords: 'break case catch classdef continue else elseif end for function global if otherwise parfor persistent return spmd switch try while', constants: 'true false pi inf nan eps' },
  { id: 'nim', label: 'Nim', group: 'Functional', exts: ['nim', 'nims', 'nimble'], line: ['#'], block: [['#[', ']#']], strings: ['"', "'"], multi: [['"""', '"""']], keywords: 'addr and as asm bind block break case cast concept const continue converter defer discard distinct div do elif else end enum except export finally for from func if import in include interface is isnot iterator let macro method mixin mod nil not notin object of or out proc ptr raise ref return shl shr static template try tuple type using var when while xor yield', constants: 'true false nil' },
  { id: 'crystal', label: 'Crystal', group: 'Functional', exts: ['cr'], ...HASH, identExtra: '?!', sigils: '@$', keywords: 'abstract alias as asm begin break case class def do else elsif end ensure enum extend for fun if in include instance_sizeof is_a? lib macro module next of out pointerof private protected require rescue return select self sizeof struct super then type typeof union uninitialized unless until when while with yield', constants: 'true false nil' },

  // Legacy / mainframe / scientific
  { id: 'pascal', label: 'Pascal / Delphi', group: 'Legacy', exts: ['pas', 'pp', 'dpr', 'dpk', 'lpr', 'inc', 'dfm', 'lfm'], line: ['//'], block: [['{', '}'], ['(*', '*)']], strings: ["'"], doubled: true, noEscape: true, ci: true, keywords: 'and array as asm begin case class const constructor destructor dispinterface div do downto else end except exports file finalization finally for function goto if implementation in inherited initialization inline interface is label library mod nil not object of or out packed procedure program property raise record repeat resourcestring set shl shr string then threadvar to try type unit until uses var while with xor private protected public published override virtual abstract overload reintroduce', types: 'integer cardinal shortint smallint longint int64 byte word longword real single double extended currency boolean char widechar ansichar pchar variant tobject', constants: 'true false nil' },
  { id: 'cobol', label: 'COBOL', group: 'Legacy', exts: ['cob', 'cbl', 'cpy', 'cobol', 'pco'], line: ['*>'], strings: ['"', "'"], doubled: true, noEscape: true, ci: true, identExtra: '-', keywords: 'accept add all and author by call cancel close compute configuration copy data delete display divide division else end end-if end-perform end-read end-evaluate environment evaluate exit file file-control fd from giving go goback identification if initialize input input-output inspect into is linkage move multiply not occurs of open or output perform pic picture procedure program-id read redefines replace return rewrite section select sort stop string subtract then thru times to until using value values varying when working-storage write zero zeros spaces space high-values low-values', constants: 'zero zeros space spaces' },
  { id: 'fortran', label: 'Fortran', group: 'Legacy', exts: ['f', 'for', 'f77', 'f90', 'f95', 'f03', 'f08', 'ftn'], line: ['!'], lineAtStart: ['C ', 'c ', '*'], strings: ["'", '"'], doubled: true, noEscape: true, ci: true, keywords: 'allocatable allocate assign call case character close common complex contains continue cycle data deallocate dimension do double else elseif end enddo endif entry equivalence exit external format function go goto if implicit in include inout integer intent interface intrinsic logical module namelist none open optional out parameter pointer precision print private program public read real recursive result return save select sequence stop subroutine target then type use where while write', constants: '.true. .false.' },
  { id: 'asm', label: 'Assembly', group: 'Legacy', exts: ['asm', 's', 'nasm', 'masm', 'a51', 'inc86'], line: [';', '#'], strings: ['"', "'"], ci: true, identExtra: '.', keywords: 'mov push pop call ret jmp je jne jz jnz jg jl jge jle ja jb cmp test add sub mul imul div idiv inc dec and or xor not shl shr lea nop int syscall section segment global extern db dw dd dq resb resw resd equ org proc endp macro endm', types: 'eax ebx ecx edx esi edi esp ebp rax rbx rcx rdx rsi rdi rsp rbp r8 r9 r10 r11 r12 r13 r14 r15 al ah bl bh cl ch dl dh ax bx cx dx' },
  { id: 'abap', label: 'ABAP', group: 'Legacy', exts: ['abap'], lineAtStart: ['*'], line: ['"'], strings: ["'", '`'], doubled: true, noEscape: true, ci: true, identExtra: '-', keywords: 'report data types begin end of type like value select from into where endselect loop at endloop if else elseif endif case when endcase do enddo while endwhile form endform perform using changing call function method endmethod class endclass definition implementation write append clear move to table tables' },
  { id: 'rpg', label: 'RPG / CL (IBM i)', group: 'Legacy', exts: ['rpg', 'rpgle', 'sqlrpgle', 'clp', 'clle'], line: ['//'], lineAtStart: ['*'], strings: ["'"], doubled: true, noEscape: true, ci: true, keywords: 'dcl-s dcl-ds dcl-pr dcl-pi dcl-proc end-ds end-pr end-pi end-proc ctl-opt if else elseif endif dow enddo dou for endfor select when other endsl begsr endsr exsr return eval chain read reade setll write update delete open close monitor on-error endmon pgm endpgm dcl chgvar sndpgmmsg call' },
  { id: 'jcl', label: 'JCL', group: 'Legacy', exts: ['jcl', 'job', 'proc'], lineAtStart: ['//*'], strings: ["'"], doubled: true, noEscape: true, ci: true, keywords: 'job exec dd proc pend set if then else endif include jcllib output pgm dsn disp space unit vol class msgclass msglevel region time cond notify sysout dcb recfm lrecl blksize' },

  // Data / config / build
  { id: 'yaml', label: 'YAML', group: 'Config', exts: ['yml', 'yaml', 'clang-format', 'clang-tidy'], line: ['#'], strings: ['"', "'"], keyColon: true, identExtra: '-.', constants: 'true false null yes no on off ~' },
  { id: 'toml', label: 'TOML', group: 'Config', exts: ['toml'], names: ['pipfile', 'cargo.lock', 'poetry.lock'], line: ['#'], strings: ['"', "'"], multi: [['"""', '"""'], ["'''", "'''"]], identExtra: '-.', keyColon: false, constants: 'true false' },
  { id: 'dockerfile', label: 'Dockerfile', group: 'Config', exts: ['dockerfile', 'containerfile'], names: ['dockerfile', 'containerfile'], line: ['#'], strings: ['"', "'"], sigils: '$', ci: true, keywords: 'from as run cmd label maintainer expose env add copy entrypoint volume user workdir arg onbuild stopsignal healthcheck shell' },
  { id: 'makefile', label: 'Makefile / CMake', group: 'Config', exts: ['mk', 'mak', 'make', 'cmake'], names: ['makefile', 'gnumakefile', 'cmakelists.txt', 'kbuild'], line: ['#'], strings: ['"', "'"], sigils: '$', ci: true, keywords: 'ifeq ifneq ifdef ifndef else endif include define endef export unexport override vpath phony all clean install cmake_minimum_required project add_executable add_library target_link_libraries target_include_directories set if elseif endif foreach endforeach function endfunction message option find_package' },
  { id: 'terraform', label: 'Terraform / HCL', group: 'Config', exts: ['tf', 'tfvars', 'hcl', 'nomad'], line: ['#', '//'], block: [['/*', '*/']], strings: ['"'], keywords: 'resource data variable output locals module provider terraform backend required_providers for_each count depends_on lifecycle dynamic for in if', constants: 'true false null' },
  { id: 'protobuf', label: 'Protocol Buffers', group: 'Config', exts: ['proto'], ...C_LIKE, keywords: 'syntax package import option message enum service rpc returns stream repeated optional required oneof map reserved extend extensions to max', types: 'double float int32 int64 uint32 uint64 sint32 sint64 fixed32 fixed64 sfixed32 sfixed64 bool string bytes', constants: 'true false' },
  { id: 'nginx', label: 'nginx / Apache conf', group: 'Config', exts: ['nginx', 'htaccess', 'vhost'], names: ['nginx.conf', '.htaccess', 'httpd.conf'], line: ['#'], strings: ['"', "'"], sigils: '$', keywords: 'server location listen server_name root index try_files proxy_pass return rewrite include upstream http events worker_processes error_page add_header ssl_certificate if set RewriteEngine RewriteRule RewriteCond Options AllowOverride Require DocumentRoot VirtualHost Directory' },
  { id: 'log', label: 'Log', group: 'Config', exts: ['log', 'out', 'err'], strings: ['"'], ci: true, keywords: 'error err fatal fail failed failure exception critical crit panic severe', types: 'warn warning info notice debug trace verbose', constants: 'true false null' },
  { id: 'csv', label: 'CSV / TSV', group: 'Config', exts: ['csv', 'tsv', 'tab', 'psv'], strings: ['"'], doubled: true, noEscape: true },

  // Documents
  { id: 'markdown', label: 'Markdown', group: 'Documents', kind: 'markdown', exts: ['md', 'markdown', 'mdown', 'mkd', 'mdx', 'rmarkdown'] },
  { id: 'latex', label: 'LaTeX / TeX', group: 'Documents', exts: ['tex', 'sty', 'cls', 'bib', 'dtx', 'ltx'], line: ['%'], strings: [], sigils: '\\', keywords: '' },
  { id: 'rst', label: 'reStructuredText', group: 'Documents', exts: ['rst', 'rest'], lineAtStart: ['..'], strings: ['`'] },
  { id: 'diff', label: 'Diff / Patch', group: 'Documents', kind: 'diff', exts: ['diff', 'patch', 'rej'] }
]

// ------------------------------------------------------------------------------------------------

/** Space-separated word list as a Set; lowercased for case-insensitive languages. */
const wordSet = (list: string | undefined, ci: boolean | undefined): Set<string> =>
  new Set((list ?? '').split(/\s+/).filter(Boolean).map((w) => (ci ? w.toLowerCase() : w)))

type Compiled = {
  def: LangDef
  keywords: Set<string>
  types: Set<string>
  constants: Set<string>
  lineWords: Set<string>
  ident: RegExp
  identStart: RegExp
}

const compiled = new Map<string, Compiled>()
/** Escapes characters that are special inside a regex character class. */
const escapeRe = (s: string): string => s.replace(/[\\\]^-]/g, '\\$&')

/** Turns a language definition into word sets and identifier regexes, cached per language id. */
function compile(def: LangDef): Compiled {
  let c = compiled.get(def.id)
  if (!c) {
    const extra = escapeRe(def.identExtra ?? '')
    c = {
      def,
      keywords: wordSet(def.keywords, def.ci),
      types: wordSet(def.types, def.ci),
      constants: wordSet(def.constants, def.ci),
      lineWords: wordSet((def.lineWord ?? []).join(' '), true),
      ident: new RegExp(`[\\p{L}_][\\p{L}\\p{N}_${extra}]*`, 'uy'),
      identStart: /[\p{L}_]/u
    }
    compiled.set(def.id, c)
  }
  return c
}

const NUMBER = /(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|(?:\d[\d_]*(?:\.\d[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?\d+)?)[a-zA-Z]*/y
const OPS = '=<>+-*/%!&|^~?:;,.()[]{}\\@#'
const IN_BLOCK = 1 // 1..63: inside block comment (index + 1)
const IN_MULTI = 64 // 64..127: inside multi-line string (index + 64)

/** Length of the sticky regex match at `at`, or 0 when it does not match there. */
function matchAt(re: RegExp, line: string, at: number): number {
  re.lastIndex = at
  const m = re.exec(line)
  return m ? m[0].length : 0
}

/** Index just past the closing delimiter, honouring escapes; -1 when the line ends first. */
function findClose(line: string, from: number, close: string, escape: boolean, doubled: boolean): number {
  let j = from
  while (j < line.length) {
    if (escape && line[j] === '\\') {
      j += 2
      continue
    }
    if (line.startsWith(close, j)) {
      if (doubled && close.length === 1 && line[j + 1] === close) {
        j += 2
        continue
      }
      return j + close.length
    }
    j++
  }
  return -1
}

/** First character after spaces and tabs from `from`, or an empty string at the end of the line. */
const nextNonSpace = (line: string, from: number): string => {
  let j = from
  while (j < line.length && (line[j] === ' ' || line[j] === '\t')) j++
  return line[j] ?? ''
}

/** Table-driven tokenizer for one line. `state` encodes an open block comment (1..63) or multi-line string (64..127) from the previous line and the returned state does the same for the next. */
function tokenizeGeneric(line: string, c: Compiled, state: number): { tokens: Token[]; state: number } {
  const { def } = c
  const tokens: Token[] = []
  const escape = !def.noEscape
  const doubled = Boolean(def.doubled)
  /** Adds a token, skipping empty ranges. */
  const push = (type: TokenType, start: number, end: number): void => {
    if (end > start) tokens.push({ type, start, end })
  }
  let i = 0

  if (state >= IN_MULTI && def.multi?.[state - IN_MULTI]) {
    const close = def.multi[state - IN_MULTI][1]
    const end = findClose(line, 0, close, escape, false)
    if (end < 0) return { tokens: line ? [{ type: 'str', start: 0, end: line.length }] : [], state }
    push('str', 0, end)
    i = end
    state = 0
  } else if (state >= IN_BLOCK && state < IN_MULTI && def.block?.[state - IN_BLOCK]) {
    const close = def.block[state - IN_BLOCK][1]
    const at = line.indexOf(close)
    if (at < 0) return { tokens: line ? [{ type: 'com', start: 0, end: line.length }] : [], state }
    push('com', 0, at + close.length)
    i = at + close.length
    state = 0
  } else {
    state = 0
  }

  /** True when only whitespace comes before `at` on the line. */
  const atLineStart = (at: number): boolean => line.slice(0, at).trim() === ''

  outer: while (i < line.length) {
    const ch = line[i]
    if (ch === ' ' || ch === '\t') {
      i++
      continue
    }
    if (def.lineAtStart && atLineStart(i)) {
      for (const m of def.lineAtStart) {
        const hit = def.ci ? line.slice(i, i + m.length).toLowerCase() === m.toLowerCase() : line.startsWith(m, i)
        if (hit) {
          push('com', i, line.length)
          break outer
        }
      }
    }
    if (def.line) for (const m of def.line) if (line.startsWith(m, i)) {
      push('com', i, line.length)
      break outer
    }
    if (def.block) {
      for (let k = 0; k < def.block.length; k++) {
        const [open, close] = def.block[k]
        if (!line.startsWith(open, i)) continue
        const at = line.indexOf(close, i + open.length)
        if (at < 0) {
          push('com', i, line.length)
          state = IN_BLOCK + k
          break outer
        }
        push('com', i, at + close.length)
        i = at + close.length
        continue outer
      }
    }
    if (def.multi) {
      for (let k = 0; k < def.multi.length; k++) {
        const [open, close] = def.multi[k]
        if (!line.startsWith(open, i)) continue
        const end = findClose(line, i + open.length, close, escape, false)
        if (end < 0) {
          push('str', i, line.length)
          state = IN_MULTI + k
          break outer
        }
        push('str', i, end)
        i = end
        continue outer
      }
    }
    if (def.preproc && ch === '#' && atLineStart(i)) {
      const len = 1 + matchAt(c.ident, line, i + 1)
      push('kw', i, i + len)
      i += len
      continue
    }
    if (def.strings?.includes(ch)) {
      let end = findClose(line, i + 1, ch, escape, doubled)
      if (end < 0) end = line.length
      push(def.keyColon && nextNonSpace(line, end) === ':' ? 'key' : 'str', i, end)
      i = end
      continue
    }
    const prevIdent = i > 0 && /[\p{L}\p{N}_]/u.test(line[i - 1])
    if (!prevIdent && (/\d/.test(ch) || (ch === '.' && /\d/.test(line[i + 1] ?? '')))) {
      const len = matchAt(NUMBER, line, i)
      if (len > 0) {
        push('num', i, i + len)
        i += len
        continue
      }
    }
    if (def.sigils && def.sigils.includes(ch) && /[\p{L}_{(]/u.test(line[i + 1] ?? '')) {
      const len = 1 + Math.max(1, matchAt(c.ident, line, i + 1))
      const word = line.slice(i, i + len)
      push(c.constants.has(def.ci ? word.toLowerCase() : word) ? 'num' : 'key', i, i + len)
      i += len
      continue
    }
    if (def.decorators && ch === '@' && c.identStart.test(line[i + 1] ?? '')) {
      const len = 1 + matchAt(c.ident, line, i + 1)
      push('type', i, i + len)
      i += len
      continue
    }
    // `-eq` style operators (PowerShell) and dotted constants (Fortran .true.) are words too.
    if (c.identStart.test(ch) || (ch === '-' && def.id === 'powershell' && /[a-z]/i.test(line[i + 1] ?? '')) || (ch === '.' && def.id === 'fortran')) {
      const len = ch === '-' || ch === '.' ? 1 + matchAt(c.ident, line, i + 1) + (line[i + 1 + matchAt(c.ident, line, i + 1)] === '.' ? 1 : 0) : matchAt(c.ident, line, i)
      const raw = line.slice(i, i + len)
      const word = def.ci ? raw.toLowerCase() : raw
      if (c.lineWords.has(raw.toLowerCase()) && (i + len === line.length || /\s/.test(line[i + len]))) {
        push('com', i, line.length)
        break
      }
      let type: TokenType = c.keywords.has(word) ? 'kw' : c.types.has(word) ? 'type' : c.constants.has(word) ? 'num' : 'text'
      if (type === 'text' && def.keyColon && nextNonSpace(line, i + len) === ':' && line[i + len + 1] !== ':') type = 'key'
      push(type, i, i + Math.max(1, len))
      i += Math.max(1, len)
      continue
    }
    push(OPS.includes(ch) ? 'op' : 'text', i, i + 1)
    i++
  }
  return { tokens, state }
}

// Markup (HTML / XML): 0 text, 1 comment, 2 inside a tag, 3 CDATA.
function tokenizeMarkup(line: string, state: number): { tokens: Token[]; state: number } {
  const tokens: Token[] = []
  /** Adds a token, skipping empty ranges. */
  const push = (type: TokenType, start: number, end: number): void => {
    if (end > start) tokens.push({ type, start, end })
  }
  let i = 0
  while (i < line.length) {
    if (state === 1 || state === 3) {
      const close = state === 1 ? '-->' : ']]>'
      const at = line.indexOf(close, i)
      if (at < 0) {
        push(state === 1 ? 'com' : 'str', i, line.length)
        return { tokens, state }
      }
      push(state === 1 ? 'com' : 'str', i, at + 3)
      i = at + 3
      state = 0
      continue
    }
    if (state === 2) {
      const ch = line[i]
      if (ch === ' ' || ch === '\t') {
        i++
      } else if (line.startsWith('/>', i) || line.startsWith('?>', i)) {
        push('op', i, i + 2)
        i += 2
        state = 0
      } else if (ch === '>') {
        push('op', i, i + 1)
        i++
        state = 0
      } else if (ch === '"' || ch === "'") {
        const at = line.indexOf(ch, i + 1)
        const end = at < 0 ? line.length : at + 1
        push('str', i, end)
        i = end
      } else if (ch === '=') {
        push('op', i, i + 1)
        i++
      } else {
        let j = i
        while (j < line.length && !/[\s=>/"']/.test(line[j])) j++
        if (j === i) j++
        push('key', i, j)
        i = j
      }
      continue
    }
    if (line.startsWith('<!--', i)) {
      state = 1
      continue
    }
    if (line.startsWith('<![CDATA[', i)) {
      state = 3
      continue
    }
    if (line[i] === '<' && /[\p{L}_/!?]/u.test(line[i + 1] ?? '')) {
      const head = /^<[/!?]?/.exec(line.slice(i))![0]
      push('op', i, i + head.length)
      let j = i + head.length
      const nameStart = j
      while (j < line.length && /[\p{L}\p{N}_:.-]/u.test(line[j])) j++
      push('kw', nameStart, j)
      i = j
      state = 2
      continue
    }
    if (line[i] === '&') {
      const m = /^&[#\w]+;/.exec(line.slice(i))
      if (m) {
        push('num', i, i + m[0].length)
        i += m[0].length
        continue
      }
    }
    let j = i + 1
    while (j < line.length && line[j] !== '<' && line[j] !== '&') j++
    i = j
  }
  return { tokens, state }
}

// Markdown: 0 normal, 1 inside a fenced code block.
function tokenizeMarkdown(line: string, state: number): { tokens: Token[]; state: number } {
  const trimmed = line.trimStart()
  const lead = line.length - trimmed.length
  const fence = /^(```|~~~)/.test(trimmed)
  if (state === 1) return { tokens: line ? [{ type: 'str', start: 0, end: line.length }] : [], state: fence ? 0 : 1 }
  if (fence) return { tokens: [{ type: 'str', start: 0, end: line.length }], state: 1 }
  if (/^#{1,6}(\s|$)/.test(trimmed)) return { tokens: [{ type: 'sec', start: lead, end: line.length }], state: 0 }
  if (trimmed.startsWith('>')) return { tokens: [{ type: 'com', start: lead, end: line.length }], state: 0 }
  const tokens: Token[] = []
  const list = /^([-*+]|\d+[.)])\s/.exec(trimmed)
  if (list) tokens.push({ type: 'op', start: lead, end: lead + list[1].length })
  const inline = /`[^`]+`|\*\*[^*]+\*\*|__[^_]+__|\[[^\]]*\]\([^)]*\)|<https?:[^>]+>/g
  for (let m = inline.exec(line); m; m = inline.exec(line)) {
    const type: TokenType = m[0].startsWith('`') ? 'str' : m[0].startsWith('[') || m[0].startsWith('<') ? 'key' : 'kw'
    tokens.push({ type, start: m.index, end: m.index + m[0].length })
  }
  tokens.sort((a, b) => a.start - b.start)
  return { tokens: tokens.filter((t, k) => k === 0 || t.start >= tokens[k - 1].end), state: 0 }
}

/** Colors a diff line by its first characters: headers, hunk markers, additions and removals. */
function tokenizeDiff(line: string): Token[] {
  if (line.length === 0) return []
  const type: TokenType | null = /^(\+\+\+|---|diff |index )/.test(line)
    ? 'sec'
    : line.startsWith('@@')
      ? 'kw'
      : line.startsWith('+')
        ? 'com'
        : line.startsWith('-')
          ? 'str'
          : null
  return type ? [{ type, start: 0, end: line.length }] : []
}

/** Tokens and the state for the next line, for a language of `LANG_DEFS`. */
export function tokenizeWith(def: LangDef, line: string, state: number): { tokens: Token[]; state: number } {
  switch (def.kind) {
    case 'markup':
      return tokenizeMarkup(line, state)
    case 'markdown':
      return tokenizeMarkdown(line, state)
    case 'diff':
      return { tokens: tokenizeDiff(line), state: 0 }
    default:
      return tokenizeGeneric(line, compile(def), state)
  }
}

const byId = new Map(LANG_DEFS.map((d) => [d.id, d]))
const byExt = new Map<string, string>()
const byName = new Map<string, string>()
for (const d of LANG_DEFS) {
  for (const e of d.exts ?? []) if (!byExt.has(e)) byExt.set(e, d.id)
  for (const n of d.names ?? []) if (!byName.has(n)) byName.set(n, d.id)
}

/** Language definition for an id, if there is one. */
export const langDef = (id: string): LangDef | undefined => byId.get(id)
/** Language id registered for a file extension. */
export const langForExt = (ext: string): string | undefined => byExt.get(ext)
/** Language id registered for a whole file name such as `Dockerfile`. */
export const langForName = (name: string): string | undefined => byName.get(name)
