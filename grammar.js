// A body line: anything that does not begin a `###` separator. Bodies are
// opaque, so this only has to recognise where the body stops.
//
// The bare-hash alternative consumes its own newline. Were it just /#{1,2}/,
// the token's DFA would happily bite `##` out of a `###` separator and the
// body would swallow the next request.
const BODY_LINE = choice(
  /[^#\n][^\n]*/,
  /#[^#\n][^\n]*/,
  /##[^#\n][^\n]*/,
  /#{1,2}\n/,
);

module.exports = grammar({
  name: "http_request",

  extras: () => [/\r/, /[ \t]+/],

  rules: {
    source_file: ($) => repeat(choice($.comment, $.variable_declaration, $.request, $.blank_line)),

    blank_line: () => /\n+/, 

    comment: () => token(choice(/#{1,2}([^#\n][^\n]*)?/, /\/\/[^\n]*/)),

    variable_declaration: ($) => seq("@", field("name", $.identifier), optional(/[ \t]*/), "=", optional(/[ \t]*/), field("value", $.variable_value), "\n"),

    identifier: () => /[A-Za-z_][A-Za-z0-9_.-]*/,
    variable_value: () => /[^\n]*/,

    // `request_line` is optional after a separator so that a request can end
    // there. That keeps `request_separator` a valid token inside the comment
    // repeat, so a following `###` out-lexes the `##` comment token instead of
    // being split into `##` + `#...` and silently merging the two blocks.
    // prec.right makes a trailing comment or blank line attach to this request
    // rather than close it. The separator-less alternative lets a file open
    // with a bare request line; prec.dynamic keeps it from stealing the request
    // line of a separator block.
    request: ($) => choice(
      prec.right(seq(
        $.request_separator,
        optional(field("name", $.request_name)),
        "\n",
        repeat(choice($.comment, $.variable_declaration, $.blank_line)),
        optional($._request_content)
      )),
      prec.dynamic(-1, $._request_content)
    ),

    _request_content: ($) => seq(
      $.request_line,
      "\n",
      repeat(seq($.header, "\n")),
      optional(field("body", $.body))
    ),

    request_separator: () => "###",
    request_name: () => /[^\n]+/,

    request_line: ($) => seq(field("method", $.method), /[ \t]+/, field("url", $.url)),

    method: () => choice("GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS", "GRAPHQL"),
    // The plain-text alternatives must exclude `{`, otherwise they out-match
    // `interpolation` (tree-sitter prefers the longest token) and `{{var}}`
    // never forms its own node. The lone "{" keeps a literal brace parseable.
    url: ($) => repeat1(choice($.interpolation, /[^\s{]+/, "{")),
    interpolation: () => /\{\{[^}\n]+\}\}/,

    header: ($) => seq(field("name", $.header_name), ":", optional(/[ \t]*/), field("value", $.header_value)),
    // The RFC 7230 token charset, minus `#`. A header name may not begin a
    // line with `#` without colliding with `comment` and `request_separator`,
    // and no real header name uses it.
    header_name: () => /[!$%&'*+\-.^_`|~A-Za-z0-9]+/,
    header_value: ($) => repeat1(choice($.interpolation, /[^{\n]+/, "{")),

    // The blank line separating headers from the body is part of the body
    // token. Consuming it separately would commit the parser to a body that
    // may not exist, forcing a MISSING body node before a `###` or at EOF.
    // Requiring at least one BODY_LINE means the token simply fails there.
    body: () => token(seq(/\n/, repeat(/\n/), BODY_LINE, repeat(choice(/\n/, BODY_LINE)))),
  }
});
