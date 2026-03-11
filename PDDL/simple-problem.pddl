(define (problem plan1)
  (:domain simple_domain)

  (:objects
    t1 t2 t3 - task
    AN-1 DS-1 - task
    s1 s2 - person
  )

  (:init
    (free s1)
    (free s2)
    (is_predecessor t2 t1)
    (is_predecessor AN-1 DS-1)
  )

  (:goal
    (and
      (completed t1)
      (completed t2)
      (completed t3)
      (completed DS-1)
    )
  )
)
