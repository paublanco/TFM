(define (problem plan_1)
  (:domain simple_domain)

  (:objects
    AN-01 AN-02 AN-03 AN-04 AN-05 AN-06 AN-07 AN-08 DI-1 DI-2 DI-3 DI-4 DI-5 DI-6 - task
    inma15 paublanco pauknapp pauupc - person
  )

  (:init
    (free inma15)
(free paublanco)
(free pauknapp)
(free pauupc)
    (is_predecessor AN-03 AN-01)
    (completed AN-03)
  )

  (:goal
    (and
      (completed AN-01)
(completed AN-02)
(completed AN-03)
(completed AN-04)
(completed AN-05)
(completed AN-06)
(completed AN-07)
(completed AN-08)
(completed DI-1)
(completed DI-2)
(completed DI-3)
(completed DI-4)
(completed DI-5)
(completed DI-6)
    )
  )
)
