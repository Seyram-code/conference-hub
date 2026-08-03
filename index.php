<?php
// Legacy PHP front controller fallback: force apex homepage to the Node app listing page.
header('Location: /conferences', true, 302);
exit;
